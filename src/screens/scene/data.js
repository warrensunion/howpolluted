// One Result per scene, whatever the kind, so every scene ends on the same
// card: { kind, value, unit, grade, tag, sources, inputs?, missing?,
// confidence?, failed?, plate, terrain?, notes, error? }. The number comes from
// exactly one place per kind (see the spec's table); the terrain read only
// picks which painted plate the scene stands on, so its failure is a note,
// not an error. Any failure of the number's own source is an `error` with the
// source's name, and then there is no value at all.
import { fetchAir, AIR_SOURCE } from '../../core/air.js';
import { gradeFor } from '../../core/grades.js';
import { TYPE_INFO } from '../../core/types.js';

async function getJson(fetchImpl, url, source) {
  let res;
  try {
    res = await fetchImpl(url);
  } catch {
    throw Object.assign(new Error('could not be reached'), { source });
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(body.message || `answered ${res.status}`), {
      source: body.source || source,
      kind: body.error,
      failed: body.failed,
    });
  }
  return body;
}

export async function loadResult(kind, lat, lon, { fetch: fetchImpl = fetch, now } = {}) {
  const q = `lat=${lat}&lon=${lon}`;
  const terrainP = getJson(fetchImpl, `/api/terrain?${q}`, 'ESA WorldCover 2021 v200').catch((e) => ({ failed: e }));
  const base = { kind, tag: TYPE_INFO[kind].tag, notes: [] };

  let number;
  try {
    if (kind === 'litter' || kind === 'water') {
      number = await getJson(fetchImpl, `/api/estimate?${q}&kind=litter`, 'HowPolluted estimate');
    } else if (kind === 'sound') {
      number = await getJson(fetchImpl, `/api/estimate?${q}&kind=sound`, 'HowPolluted estimate');
    } else if (kind === 'light') {
      number = await getJson(fetchImpl, `/api/light?${q}`, 'World Atlas of Artificial Night Sky Brightness');
    } else if (kind === 'air') {
      const a = await fetchAir(lat, lon, { fetch: fetchImpl, now });
      number = {
        value: a.pm25, unit: 'µg/m³', grade: gradeFor('air', a.pm25).grade, tag: 'Modelled',
        sources: [AIR_SOURCE], air: a,
      };
    }
  } catch (err) {
    number = { error: { source: err.source, message: err.message, kind: err.kind, failed: err.failed || [] } };
  }

  const terrain = await terrainP;
  const plate = kind === 'water' ? 'water' : kind === 'light' ? 'night-city' : terrain.failed ? 'land' : terrain.plate;
  if (terrain.failed && kind !== 'water' && kind !== 'light') {
    base.notes.push(`The ground could not be read (${terrain.failed.source}), so this is shown on the land scene.`);
  }
  return { ...base, ...number, kind, plate, terrain: terrain.failed ? null : terrain };
}
