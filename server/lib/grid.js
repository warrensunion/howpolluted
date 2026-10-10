// The bundled world grids (population density, artificial sky brightness):
// equirectangular, north to south, one value per cell, stored as log1p-scaled
// 16-bit integers and gzipped. Log scale because both quantities span five
// orders of magnitude and what matters is the ratio, not the last person or
// the last microcandela; 16 bits keeps the round trip within 0.5%. A cell
// with no data (NaN when built) samples as null, never as zero.
//
// Files: data/<name>.json (the header below) + data/<name>.bin.gz. Read only
// by the server, so visitors never download them.
import fs from 'node:fs';
import zlib from 'node:zlib';

const U16 = 65534; // largest value; 65535 is the no-data sentinel
const NODATA = 65535;

export function encodeGrid(values, meta) {
  let max = 0;
  for (const v of values) if (v > max && Number.isFinite(v)) max = v;
  const scale = max > 0 ? U16 / Math.log1p(max) : 1;
  const u = new Uint16Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    u[i] = Number.isNaN(v) ? NODATA : Number.isFinite(v) && v > 0 ? Math.min(U16, Math.round(Math.log1p(v) * scale)) : 0;
  }
  const header = { ...meta, encoding: 'log1p-u16', scale, nodataValue: NODATA };
  const body = zlib.gzipSync(Buffer.from(u.buffer), { level: 9 });
  return { header, body };
}

export function decodeGrid(header, body) {
  const raw = zlib.gunzipSync(body);
  const u = new Uint16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
  const { w, h, west, north, step, scale } = header;
  if (u.length !== w * h) throw new Error(`grid ${header.name}: ${u.length} cells, expected ${w * h}`);
  return {
    meta: header,
    sample(lat, lon) {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const col = Math.min(w - 1, Math.max(0, Math.floor((lon - west) / step)));
      const row = Math.min(h - 1, Math.max(0, Math.floor((north - lat) / step)));
      const q = u[row * w + col];
      if (header.nodataValue !== undefined && q === header.nodataValue) return null;
      return q === 0 ? 0 : Math.expm1(q / scale);
    },
  };
}

const loaded = new Map();
const DATA = new URL('../../data/', import.meta.url);

export function hasGrid(name) {
  return fs.existsSync(new URL(`${name}.json`, DATA));
}

export function loadGrid(name) {
  if (!loaded.has(name)) {
    const header = JSON.parse(fs.readFileSync(new URL(`${name}.json`, DATA), 'utf8'));
    loaded.set(name, decodeGrid(header, fs.readFileSync(new URL(`${name}.bin.gz`, DATA))));
  }
  return loaded.get(name);
}
