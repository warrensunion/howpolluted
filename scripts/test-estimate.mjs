// Litter and noise have no per-point dataset anywhere, so these two numbers
// are open formulas. The tests pin what the card promises: quiet places grade
// well, dense ones badly, every input's share adds up to the number shown,
// and a missing input is named, never silently zeroed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { litterEstimate, soundEstimate } from '../src/core/estimate.js';
import { gradeFor } from '../src/core/grades.js';
import { measureOsm } from '../server/lib/overpass.js';
import estimate from '../server/handlers/estimate.js';

const EMPTY = { pop: 0, roadDensity: 0, majorRoadDensity: 0, railDensity: 0, airportKm: Infinity, coastKm: Infinity, terrainCode: 30 };
const CITY = { pop: 8000, roadDensity: 20, majorRoadDensity: 5, railDensity: 1, airportKm: Infinity, coastKm: Infinity, terrainCode: 50 };
const sumEffects = (e) => e.inputs.reduce((s, i) => s + i.effect, 0);

test('an empty grassland grades Good for both', () => {
  assert.equal(gradeFor('litter', litterEstimate(EMPTY).value).grade, 'Good');
  assert.equal(gradeFor('sound', soundEstimate(EMPTY).value).grade, 'Good');
});

test('a dense city grades at least Moderate for litter and is 60 dB or louder', () => {
  const l = litterEstimate(CITY);
  assert.ok(gradeFor('litter', l.value).index >= 2, `litter ${l.value}`);
  const s = soundEstimate(CITY);
  assert.ok(s.value >= 60, `sound ${s.value}`);
  assert.ok(s.value <= 80);
});

test('effects add up to the value shown', () => {
  for (const f of [litterEstimate, soundEstimate]) {
    for (const inp of [EMPTY, CITY, { ...CITY, coastKm: 0.5, airportKm: 3 }]) {
      const e = f(inp);
      assert.ok(Math.abs(sumEffects(e) - e.value) <= Math.max(0.01, e.value * 0.01), `${f.name}: ${sumEffects(e)} vs ${e.value}`);
    }
  }
});

test('missing inputs are named and lower the confidence', () => {
  const only = { pop: 500, roadDensity: null, majorRoadDensity: null, railDensity: null, airportKm: undefined, coastKm: undefined, terrainCode: null };
  const l = litterEstimate(only);
  assert.equal(l.confidence, 'low');
  assert.ok(l.missing.includes('Road density'));
  assert.ok(l.missing.includes('Land cover'));
  const s = soundEstimate(only);
  assert.equal(s.confidence, 'low');
  assert.ok(s.missing.includes('Major roads'));
  assert.equal(litterEstimate(CITY).confidence, 'high');
});

test('snow lowers litter, built-up raises it', () => {
  assert.ok(litterEstimate({ ...CITY, terrainCode: 70 }).value < litterEstimate({ ...CITY, terrainCode: 30 }).value);
  assert.ok(litterEstimate({ ...CITY, terrainCode: 50 }).value > litterEstimate({ ...CITY, terrainCode: 30 }).value);
});

test('measureOsm turns Overpass geometry into densities and distances', () => {
  // A 1 km east-west primary road through the point, a coastline 0.5 km north.
  const lat = 0, lon = 0, dLon = 1 / 111.32;
  const osm = measureOsm({
    elements: [
      { type: 'way', tags: { highway: 'primary' }, geometry: [{ lat, lon: -dLon / 2 }, { lat, lon: dLon / 2 }] },
      { type: 'way', tags: { highway: 'residential' }, geometry: [{ lat: 0.001, lon: -dLon / 2 }, { lat: 0.001, lon: dLon / 2 }] },
      { type: 'way', tags: { natural: 'coastline' }, geometry: [{ lat: 0.5 / 110.57, lon: -0.01 }, { lat: 0.5 / 110.57, lon: 0.01 }] },
      { type: 'node', tags: { aeroway: 'aerodrome', iata: 'XXX' }, lat: 0, lon: 3 * dLon },
    ],
  }, lat, lon, 1000);
  const area = Math.PI;
  assert.ok(Math.abs(osm.majorRoadDensity - 1 / area) < 0.02, `major ${osm.majorRoadDensity}`);
  assert.ok(Math.abs(osm.roadDensity - 2 / area) < 0.04, `all ${osm.roadDensity}`);
  assert.ok(Math.abs(osm.coastKm - 0.5) < 0.05, `coast ${osm.coastKm}`);
  assert.ok(Math.abs(osm.airportKm - 3) < 0.05, `airport ${osm.airportKm}`);
  assert.equal(osm.railDensity, 0);
});

const stubTerrain = async () => ({ code: 50, label: 'Built-up', plate: 'land', agreement: 0.9 });

test('Overpass busy still gives an estimate, naming what is missing', async () => {
  const out = await estimate({ method: 'GET', query: { lat: '43.65', lon: '-79.38', kind: 'litter' } }, {}, {
    fetch: async () => new Response('busy', { status: 429 }),
    classify: stubTerrain,
    pop: () => 3000,
  });
  assert.equal(out.status, 200);
  assert.equal(out.body.tag, 'Estimate');
  assert.ok(out.body.missing.includes('Road density'));
  assert.ok(out.body.failed.some((f) => /OpenStreetMap/.test(f.source)));
  assert.ok(Number.isFinite(out.body.value));
});

test('the handler refuses an unknown kind and a bad point', async () => {
  assert.equal((await estimate({ method: 'GET', query: { lat: '1', lon: '1', kind: 'foo' } }, {})).status, 400);
  assert.equal((await estimate({ method: 'GET', query: { lat: '91', lon: '1', kind: 'sound' } }, {})).status, 400);
});

test('"none nearby" survives JSON as words, not null', () => {
  const e = JSON.parse(JSON.stringify(litterEstimate(EMPTY)));
  const coast = e.inputs.find((i) => i.key === 'coast');
  assert.equal(coast.display, 'none within 2 km');
  const s = JSON.parse(JSON.stringify(soundEstimate(CITY)));
  assert.equal(s.inputs.find((i) => i.key === 'airport').display, 'none within 8 km');
  assert.equal(s.inputs.find((i) => i.key === 'major').display, '5 km/km²');
  assert.equal(e.inputs.find((i) => i.key === 'terrain').display, 'Grassland');
});

test('with almost every input missing there is no number, only the failures', async () => {
  const out = await estimate({ method: 'GET', query: { lat: '10', lon: '10', kind: 'sound' } }, {}, {
    fetch: async () => new Response('busy', { status: 429 }),
    classify: stubTerrain,
    pop: () => { throw Object.assign(new Error('grid missing'), { source: 'GHS-POP 2020' }); },
  });
  assert.equal(out.status, 503);
  assert.equal(out.body.error, 'source');
  assert.equal(out.body.value, undefined);
  assert.ok(out.body.failed.length >= 2);
});

test('Overpass 200 with a runtime-error remark is a failure, not empty streets', async () => {
  const { fetchOsm } = await import('../server/lib/overpass.js');
  const body = JSON.stringify({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3 after 21 seconds.' });
  await assert.rejects(fetchOsm(43.65, -79.38, 1000, { fetch: async () => new Response(body, { status: 200 }) }), (e) => /OpenStreetMap/.test(e.source));
});

test('all Overpass mirrors share one deadline', async () => {
  const { fetchOsm } = await import('../server/lib/overpass.js');
  const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const t0 = Date.now();
  await assert.rejects(fetchOsm(1, 1, 1000, { fetch: hang, deadlineMs: 300 }));
  assert.ok(Date.now() - t0 < 700, `took ${Date.now() - t0} ms`);
});

test('a failed source is not credited, and is listed as failed', async () => {
  const out = await estimate({ method: 'GET', query: { lat: '43.65', lon: '-79.38', kind: 'litter' } }, {}, {
    fetch: async () => new Response('busy', { status: 429 }),
    classify: stubTerrain,
    pop: () => 3000,
  });
  assert.ok(!out.body.sources.some((s) => /OpenStreetMap/.test(s.name)));
  assert.ok(out.body.failed.some((f) => /OpenStreetMap/.test(f.source)));
});
