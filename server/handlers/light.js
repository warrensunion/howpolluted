// GET /api/light?lat=&lon= -> artificial sky brightness as a ratio to the
// natural night sky, from the bundled World Atlas grid (Falchi et al. 2016).
// The atlas is a model calibrated on satellite and ground data, hence
// Modelled. Until data/atlas.* is built from the GFZ file it answers 503
// not-available, and the card says so instead of showing a number.
import { json, badRequest, readPoint } from '../http.js';
import { hasGrid, loadGrid } from '../lib/grid.js';
import { gradeFor } from '../../src/core/grades.js';

const NATURAL_MCD = 0.174; // natural zenith sky, 174 µcd/m² (Falchi et al. 2016)
const SOURCE = 'The New World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016)';

const defaultGrid = () => (hasGrid('atlas') ? loadGrid('atlas') : null);

export default async function light({ method, query }, _env, deps = {}) {
  if (method !== 'GET') return json(405, { error: 'method' });
  const p = readPoint(query);
  if (!p) return badRequest('lat must be -90..90 and lon -180..180.');
  const grid = 'grid' in deps ? deps.grid : defaultGrid();
  if (!grid) {
    return json(503, {
      error: 'not-available', source: SOURCE,
      message: 'The sky-brightness atlas has not been added to HowPolluted yet.',
    });
  }
  const mcd = grid.sample(p.lat, p.lon);
  if (mcd === null || mcd === undefined) {
    return json(503, { error: 'not-available', source: SOURCE, message: 'This point is outside the sky-brightness atlas.' });
  }
  const value = mcd / NATURAL_MCD;
  return json(200, {
    kind: 'light',
    tag: 'Modelled',
    value,
    unit: '× natural sky',
    mcd,
    grade: gradeFor('light', value).grade,
    sources: [{ name: grid.meta.source, url: grid.meta.url, license: grid.meta.license }],
  }, { 'Cache-Control': 'public, max-age=86400' });
}
