// The terrain read: ESA WorldCover 2021 (10 m, CC BY 4.0) straight from its
// public S3 bucket. Each 3x3 degree tile is a 36000 px COG; we fetch its
// header once (cached), then only the internal 1024 px tile(s) under a 21x21
// pixel window (~210 m) round the point, and call the most common class.
// "How sure" is the share of the window's valid pixels that agree.
//
// WorldCover only publishes tiles that hold land; a 3 degree cell with no
// tile (S3 answers 404) is open ocean, and we say that rather than pretend
// we measured it.
import { parseTiff, readWindow, NeedMoreBytes } from './tiff.js';
import { WORLDCOVER, plateFor } from '../../src/core/terrain.js';

export const SOURCE = {
  name: 'ESA WorldCover 2021 v200',
  url: 'https://esa-worldcover.org/',
  license: 'CC BY 4.0',
};
const BASE = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/';
const WINDOW = 21;

export class SourceError extends Error {
  constructor(source, message) {
    super(message);
    this.source = source;
  }
}

export function tileName(lat, lon) {
  const la = Math.min(87, Math.floor(lat / 3) * 3);
  const lo = Math.min(177, Math.floor(lon / 3) * 3);
  const ns = la < 0 ? 'S' : 'N';
  const ew = lo < 0 ? 'W' : 'E';
  return `${ns}${String(Math.abs(la)).padStart(2, '0')}${ew}${String(Math.abs(lo)).padStart(3, '0')}`;
}

export const tileUrl = (name) => `${BASE}ESA_WorldCover_10m_2021_v200_${name}_Map.tif`;

const headers = new Map(); // tile name -> Promise<info | null>
const MAX_HEADERS = 64;

function rangeSource(url, fetchImpl, timeoutMs) {
  return {
    async read(offset, length) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, signal: ctl.signal });
        if (res.status === 404) return null;
        // Only a ranged answer: a 200 would be the whole 100 MB tile.
        if (res.status !== 206) throw new SourceError(SOURCE.name, `WorldCover answered ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
      } catch (err) {
        if (err instanceof SourceError) throw err;
        throw new SourceError(SOURCE.name, err.name === 'AbortError' ? 'WorldCover timed out' : 'WorldCover could not be reached');
      } finally {
        clearTimeout(t);
      }
    },
  };
}

async function loadHeader(source) {
  let size = 65536;
  for (;;) {
    const bytes = await source.read(0, size);
    if (bytes === null) return null;
    try {
      return parseTiff(bytes);
    } catch (err) {
      if (err instanceof NeedMoreBytes && size < 4 * 1048576) { size = Math.max(size * 2, err.needed); continue; }
      throw err;
    }
  }
}

export async function classifyPoint(lat, lon, { fetch: fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  // WorldCover stops at 60°S: a missing tile there is not ocean, it is no
  // reading at all. Shown on the snow scene, said to be a stand-in.
  if (lat < -60) {
    return {
      code: null, label: 'Outside WorldCover', plate: 'snow', agreement: null, pixels: 0,
      note: 'WorldCover stops at 60°S, so there is no land-cover reading here (most of Antarctica is snow and ice).',
      source: SOURCE,
    };
  }
  const name = tileName(lat, lon);
  const url = tileUrl(name);
  const source = rangeSource(url, fetchImpl, timeoutMs);
  if (!headers.has(name)) {
    if (headers.size >= MAX_HEADERS) headers.delete(headers.keys().next().value);
    headers.set(name, loadHeader(source).catch((e) => { headers.delete(name); throw e; }));
  }
  const info = await headers.get(name);
  if (!info) {
    return {
      code: 80, label: 'Open ocean', plate: 'water', agreement: null, pixels: 0,
      note: 'No WorldCover tile covers this point: it is outside WorldCover\'s land tiles, so open ocean.',
      source: SOURCE,
    };
  }
  const [, , , west, north] = info.tiepoint;
  const [sx, sy] = info.pixelScale;
  const px = Math.floor((lon - west) / sx);
  const py = Math.floor((north - lat) / sy);
  const half = (WINDOW - 1) / 2;
  const win = await readWindow(source, info, px - half, py - half, WINDOW, WINDOW);
  const counts = new Map();
  let valid = 0;
  for (const v of win.data) {
    if (v === 0 || !(v in WORLDCOVER)) continue;
    valid++;
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  if (!valid) {
    return {
      code: 80, label: 'Open ocean', plate: 'water', agreement: null, pixels: 0,
      note: 'WorldCover has no land class here (no-data pixels), so open water.',
      source: SOURCE,
    };
  }
  let code = 0;
  let best = -1;
  for (const [c, n] of counts) if (n > best) { best = n; code = c; }
  return {
    code,
    label: WORLDCOVER[code],
    plate: plateFor(code),
    agreement: best / valid,
    pixels: valid,
    source: SOURCE,
  };
}
