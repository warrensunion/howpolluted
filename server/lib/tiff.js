// A small reader for the GeoTIFFs this app needs (WorldCover's Cloud-Optimized
// tiles, and the population and sky-brightness grids built by
// scripts/build-grids.mjs), written instead of adding the `geotiff` package:
// we only ever read one band of a little-endian classic or Big TIFF, tiled or
// striped, uncompressed / LZW / DEFLATE, with or without the horizontal
// predictor. Anything else is refused by name rather than misread.
//
// A COG puts its header and tile index in the first few KB, so a caller can
// fetch a small range, parse it, then fetch only the tiles a window touches.
import zlib from 'node:zlib';

const TAGS = {
  256: 'width', 257: 'height', 258: 'bitsPerSample', 259: 'compression',
  273: 'stripOffsets', 277: 'samplesPerPixel', 278: 'rowsPerStrip', 279: 'stripByteCounts',
  284: 'planarConfig', 317: 'predictor', 322: 'tileWidth', 323: 'tileHeight',
  324: 'tileOffsets', 325: 'tileByteCounts', 339: 'sampleFormat',
  33550: 'pixelScale', 33922: 'tiepoint', 42113: 'nodata',
};
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };

export class NeedMoreBytes extends Error {
  constructor(needed) {
    super(`TIFF header needs ${needed} bytes`);
    this.needed = needed;
  }
}

function readValues(dv, type, count, at) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const o = at + i * SIZE[type];
    switch (type) {
      case 1: case 2: case 7: out.push(dv.getUint8(o)); break;
      case 3: out.push(dv.getUint16(o, true)); break;
      case 4: out.push(dv.getUint32(o, true)); break;
      case 6: out.push(dv.getInt8(o)); break;
      case 8: out.push(dv.getInt16(o, true)); break;
      case 9: out.push(dv.getInt32(o, true)); break;
      case 11: out.push(dv.getFloat32(o, true)); break;
      case 12: out.push(dv.getFloat64(o, true)); break;
      case 16: out.push(Number(dv.getBigUint64(o, true))); break;
      default: throw new Error(`TIFF tag type ${type} not supported`);
    }
  }
  return out;
}

export function parseTiff(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] !== 0x49 || bytes[1] !== 0x49) throw new Error('Only little-endian TIFF is supported');
  const version = dv.getUint16(2, true);
  if (version !== 42 && version !== 43) throw new Error(`Not a TIFF (version ${version})`);
  // BigTIFF (43) widens every count and offset to 64 bits and each IFD entry
  // to 20 bytes; GHSL's population grid is one.
  const big = version === 43;
  const entrySize = big ? 20 : 12;
  const inline = big ? 8 : 4;
  const ifd = big ? Number(dv.getBigUint64(8, true)) : dv.getUint32(4, true);
  const countSize = big ? 8 : 2;
  if (ifd + countSize > bytes.length) throw new NeedMoreBytes(ifd + countSize);
  const n = big ? Number(dv.getBigUint64(ifd, true)) : dv.getUint16(ifd, true);
  if (ifd + countSize + n * entrySize > bytes.length) throw new NeedMoreBytes(ifd + countSize + n * entrySize);
  const raw = {};
  for (let i = 0; i < n; i++) {
    const e = ifd + countSize + i * entrySize;
    const tag = dv.getUint16(e, true);
    const name = TAGS[tag];
    if (!name) continue;
    const type = dv.getUint16(e + 2, true);
    const count = big ? Number(dv.getBigUint64(e + 4, true)) : dv.getUint32(e + 4, true);
    const valueAt = big ? e + 12 : e + 8;
    const size = SIZE[type] * count;
    const at = size <= inline ? valueAt : big ? Number(dv.getBigUint64(valueAt, true)) : dv.getUint32(valueAt, true);
    if (at + size > bytes.length) throw new NeedMoreBytes(at + size);
    if (type === 2) {
      raw[name] = new TextDecoder().decode(bytes.subarray(at, at + count)).replace(/\0+$/, '');
    } else {
      raw[name] = readValues(dv, type, count, at);
    }
  }
  const one = (k, d) => (raw[k] ? raw[k][0] : d);
  const width = one('width');
  const height = one('height');
  const tiled = !!raw.tileOffsets;
  const info = {
    width,
    height,
    tiled,
    tileWidth: tiled ? one('tileWidth') : width,
    tileHeight: tiled ? one('tileHeight') : one('rowsPerStrip', height),
    tileOffsets: tiled ? raw.tileOffsets : raw.stripOffsets,
    tileByteCounts: tiled ? raw.tileByteCounts : raw.stripByteCounts,
    compression: one('compression', 1),
    predictor: one('predictor', 1),
    bitsPerSample: one('bitsPerSample', 8),
    sampleFormat: one('sampleFormat', 1),
    samplesPerPixel: one('samplesPerPixel', 1),
    pixelScale: raw.pixelScale || null,
    tiepoint: raw.tiepoint || null,
    nodata: raw.nodata !== undefined ? Number(raw.nodata) : null,
  };
  if (info.samplesPerPixel !== 1) throw new Error('Only single-band TIFF is supported');
  if (![1, 5, 8, 32946].includes(info.compression)) throw new Error(`TIFF compression ${info.compression} not supported`);
  info.tilesAcross = Math.ceil(width / info.tileWidth);
  return info;
}

// TIFF's LZW: MSB-first codes, 9 to 12 bits, "early change" (the width grows
// one code before the table fills), 256 = clear, 257 = end.
function lzwDecode(input, expected) {
  const out = new Uint8Array(expected);
  let o = 0;
  let bitPos = 0;
  const totalBits = input.length * 8;
  let dict = [];
  let width = 9;
  let prev = null;
  const reset = () => {
    dict = [];
    for (let i = 0; i < 256; i++) dict.push(Uint8Array.of(i));
    dict.push(null, null);
    width = 9;
    prev = null;
  };
  reset();
  while (bitPos + width <= totalBits) {
    let code = 0;
    for (let i = 0; i < width; i++) {
      const bit = (input[(bitPos + i) >> 3] >> (7 - ((bitPos + i) & 7))) & 1;
      code = (code << 1) | bit;
    }
    bitPos += width;
    if (code === 256) { reset(); continue; }
    if (code === 257) break;
    let entry;
    if (code < dict.length && dict[code]) entry = dict[code];
    else if (prev) { entry = new Uint8Array(prev.length + 1); entry.set(prev); entry[prev.length] = prev[0]; }
    else throw new Error('Corrupt LZW stream');
    if (o + entry.length > out.length) { out.set(entry.subarray(0, out.length - o), o); o = out.length; break; }
    out.set(entry, o);
    o += entry.length;
    if (prev) {
      const add = new Uint8Array(prev.length + 1);
      add.set(prev);
      add[prev.length] = entry[0];
      dict.push(add);
    }
    prev = entry;
    if (dict.length + 1 >= 1 << width && width < 12) width++;
  }
  return out;
}

function typed(info, buf) {
  const { bitsPerSample: bits, sampleFormat: fmt } = info;
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  if (bits === 8) return fmt === 2 ? new Int8Array(ab) : new Uint8Array(ab);
  if (bits === 16) return fmt === 2 ? new Int16Array(ab) : new Uint16Array(ab);
  if (bits === 32) return fmt === 3 ? new Float32Array(ab) : fmt === 2 ? new Int32Array(ab) : new Uint32Array(ab);
  if (bits === 64 && fmt === 3) return new Float64Array(ab);
  throw new Error(`TIFF ${bits}-bit format ${fmt} not supported`);
}

export function decodeTile(info, compressed, rows = info.tileHeight) {
  const bytesPer = info.bitsPerSample / 8;
  const expected = info.tileWidth * rows * bytesPer;
  let buf;
  if (info.compression === 1) buf = compressed;
  else if (info.compression === 5) buf = lzwDecode(compressed, expected);
  else buf = zlib.inflateSync(compressed);
  const arr = typed(info, new Uint8Array(buf.buffer, buf.byteOffset, Math.min(buf.byteLength, expected)));
  if (info.predictor === 2) {
    const w = info.tileWidth;
    for (let r = 0; r < rows; r++) {
      for (let c = 1; c < w; c++) arr[r * w + c] += arr[r * w + c - 1];
    }
  } else if (info.predictor === 3) {
    throw new Error('TIFF floating-point predictor not supported');
  }
  return arr;
}

// Reads a w x h window (clipped to the image) starting at pixel (x0, y0),
// fetching each internal tile it touches once. `source.read(offset, length)`
// returns bytes; a cache of decoded tiles may be passed in to share across
// calls.
export async function readWindow(source, info, x0, y0, w, h, cache = new Map()) {
  const cx0 = Math.max(0, x0);
  const cy0 = Math.max(0, y0);
  const cx1 = Math.min(info.width, x0 + w);
  const cy1 = Math.min(info.height, y0 + h);
  const cw = Math.max(0, cx1 - cx0);
  const ch = Math.max(0, cy1 - cy0);
  const ArrayType = typed(info, new Uint8Array(0)).constructor;
  const data = new ArrayType(cw * ch);
  const { tileWidth: tw, tileHeight: th } = info;
  for (let ty = Math.floor(cy0 / th); ty <= Math.floor((cy1 - 1) / th) && ch; ty++) {
    for (let tx = Math.floor(cx0 / tw); tx <= Math.floor((cx1 - 1) / tw) && cw; tx++) {
      const idx = ty * info.tilesAcross + tx;
      let tile = cache.get(idx);
      if (!tile) {
        const len = info.tileByteCounts[idx];
        const rows = info.tiled ? th : Math.min(th, info.height - ty * th);
        tile = len ? decodeTile(info, await source.read(info.tileOffsets[idx], len), rows) : null;
        cache.set(idx, tile);
      }
      const ys = Math.max(cy0, ty * th);
      const ye = Math.min(cy1, (ty + 1) * th);
      const xs = Math.max(cx0, tx * tw);
      const xe = Math.min(cx1, (tx + 1) * tw);
      for (let y = ys; y < ye; y++) {
        for (let x = xs; x < xe; x++) {
          data[(y - cy0) * cw + (x - cx0)] = tile ? tile[(y - ty * th) * tw + (x - tx * tw)] : 0;
        }
      }
    }
  }
  return { data, w: cw, h: ch, x0: cx0, y0: cy0 };
}
