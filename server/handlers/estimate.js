// GET /api/estimate?lat=&lon=&kind=litter|sound -> one of the two estimates.
// Its three inputs come from three places (OpenStreetMap, the bundled
// population grid, WorldCover) read in parallel; whichever fails is named in
// `failed` and its inputs in `missing`, and the estimate still runs on the
// rest with its confidence lowered. Only a bad request is ever an error here.
import { json, badRequest, readPoint } from '../http.js';
import { fetchOsm, SOURCE as OSM } from '../lib/overpass.js';
import { classifyPoint, SOURCE as WORLDCOVER } from '../lib/worldcover.js';
import { hasGrid, loadGrid } from '../lib/grid.js';
import { litterEstimate, soundEstimate } from '../../src/core/estimate.js';
import { gradeFor } from '../../src/core/grades.js';

const RADIUS = { litter: 1000, sound: 1500 };
const cache = new Map();

function defaultPop(lat, lon) {
  if (!hasGrid('pop')) throw Object.assign(new Error('The population grid is not built.'), { source: 'GHS-POP 2020' });
  return loadGrid('pop').sample(lat, lon);
}

function popSource() {
  try {
    const m = loadGrid('pop').meta;
    return { name: m.source, url: m.url, license: m.license };
  } catch {
    return { name: 'GHS-POP 2020 (European Commission JRC)', url: 'https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php', license: 'CC BY 4.0' };
  }
}

export default async function estimate({ method, query }, _env, deps = {}) {
  if (method !== 'GET') return json(405, { error: 'method' });
  const p = readPoint(query);
  if (!p) return badRequest('lat must be -90..90 and lon -180..180.');
  const kind = query.kind;
  if (!RADIUS[kind]) return badRequest('kind must be litter or sound.');
  const key = `${kind}:${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
  if (!deps.fetch && cache.has(key)) return json(200, cache.get(key));

  const { fetch: fetchImpl = fetch, classify = classifyPoint, pop = defaultPop } = deps;
  const [osm, terrain, people] = await Promise.allSettled([
    fetchOsm(p.lat, p.lon, RADIUS[kind], { fetch: fetchImpl }),
    kind === 'litter' ? classify(p.lat, p.lon, { fetch: fetchImpl }) : Promise.resolve(null),
    Promise.resolve().then(() => pop(p.lat, p.lon)),
  ]);
  const failed = [];
  const fail = (r, fallback) => failed.push({ source: r.reason?.source || fallback, message: r.reason?.message || 'failed' });
  if (osm.status === 'rejected') fail(osm, OSM.name);
  if (terrain.status === 'rejected') fail(terrain, WORLDCOVER.name);
  if (people.status === 'rejected') fail(people, 'GHS-POP 2020');
  const o = osm.status === 'fulfilled' ? osm.value : {};
  const inputs = {
    pop: people.status === 'fulfilled' ? people.value : null,
    roadDensity: o.roadDensity ?? null,
    majorRoadDensity: o.majorRoadDensity ?? null,
    railDensity: o.railDensity ?? null,
    airportKm: o.airportKm ?? null,
    coastKm: o.coastKm ?? null,
    terrainCode: terrain.status === 'fulfilled' && terrain.value ? terrain.value.code ?? null : null,
  };
  const e = kind === 'litter' ? litterEstimate(inputs) : soundEstimate(inputs);
  // An estimate from one input or none is the formula's baseline, not a
  // reading of this place: say what failed and show no number.
  const present = e.inputs.length - 1;
  if (present < 2) {
    return json(503, { error: 'source', kind, failed, message: 'Too few of the estimate\'s inputs could be read here to give a number.' });
  }
  // Credit only the sources that answered; the ones that failed are listed
  // in `failed` and named on the card.
  const sources = [];
  if (people.status === 'fulfilled') sources.push(popSource());
  if (osm.status === 'fulfilled') sources.push(OSM);
  if (kind === 'litter' && terrain.status === 'fulfilled' && terrain.value?.code) sources.push(WORLDCOVER);
  const body = {
    kind,
    tag: 'Estimate',
    ...e,
    grade: gradeFor(kind, e.value).grade,
    failed,
    sources,
    radiusM: RADIUS[kind],
  };
  if (!failed.length) {
    if (cache.size > 2000) cache.clear();
    cache.set(key, body);
  }
  return json(200, body);
}
