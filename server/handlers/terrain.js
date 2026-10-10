// GET /api/terrain?lat=&lon= -> what the ground is at a point (WorldCover).
// Results are cached per point to 4 decimals (~10 m, one WorldCover pixel),
// since the land cover map does not change between requests.
import { json, badRequest, readPoint } from '../http.js';
import { classifyPoint, SOURCE } from '../lib/worldcover.js';

const cache = new Map();

export default async function terrain({ method, query }, _env, deps = {}) {
  if (method !== 'GET') return json(405, { error: 'method' });
  const p = readPoint(query);
  if (!p) return badRequest('lat must be -90..90 and lon -180..180.');
  const key = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
  if (cache.has(key)) return json(200, cache.get(key), { 'Cache-Control': 'public, max-age=86400' });
  try {
    const r = await classifyPoint(p.lat, p.lon, deps);
    if (cache.size > 2000) cache.clear();
    cache.set(key, r);
    return json(200, r, { 'Cache-Control': 'public, max-age=86400' });
  } catch (err) {
    return json(502, { error: 'source', source: err.source || SOURCE.name, message: err.source ? err.message : 'The land-cover read failed.' });
  }
}
