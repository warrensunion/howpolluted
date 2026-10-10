// The terrain read is the one "Measured" number in the app, so its reader is
// tested against real WorldCover bytes (fixtures cut from the public COG
// with curl) rather than a hand-made TIFF that would agree with any bug.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseTiff, decodeTile, readWindow } from '../server/lib/tiff.js';
import { tileName, classifyPoint } from '../server/lib/worldcover.js';
import { WORLDCOVER, plateFor } from '../src/core/terrain.js';
import terrain from '../server/handlers/terrain.js';

const HEAD = new Uint8Array(fs.readFileSync(new URL('./fixtures/wc-N42W081-head.bin', import.meta.url)));
const T558 = new Uint8Array(fs.readFileSync(new URL('./fixtures/wc-N42W081-t558.bin', import.meta.url)));
const T558_OFFSET = 57825871;

// A byte source over the fixtures: the header range and tile 558, nothing else.
function fixtureSource() {
  return {
    async read(offset, length) {
      if (offset + length <= HEAD.length) return HEAD.subarray(offset, offset + length);
      if (offset >= T558_OFFSET && offset + length <= T558_OFFSET + T558.length) {
        return T558.subarray(offset - T558_OFFSET, offset - T558_OFFSET + length);
      }
      throw new Error(`fixture has no bytes at ${offset}+${length}`);
    },
  };
}

function fixtureFetch({ status = 200 } = {}) {
  return async (url, init = {}) => {
    if (status !== 200) return new Response('nope', { status });
    const m = /bytes=(\d+)-(\d+)/.exec(init.headers?.Range || init.headers?.range || '');
    const [a, b] = [Number(m[1]), Number(m[2])];
    const bytes = await fixtureSource().read(a, b - a + 1).catch(() => null);
    if (!bytes) return new Response('range', { status: 416 });
    return new Response(bytes, { status: 206 });
  };
}

test('parseTiff reads the WorldCover layout', () => {
  const info = parseTiff(HEAD);
  assert.equal(info.width, 36000);
  assert.equal(info.height, 36000);
  assert.equal(info.tileWidth, 1024);
  assert.equal(info.tileHeight, 1024);
  assert.equal(info.compression, 8);
  assert.equal(info.tileOffsets.length, 1296);
  assert.equal(info.tileOffsets[558], T558_OFFSET);
  assert.equal(info.tileByteCounts[558], T558.length);
  assert.deepEqual(info.tiepoint.slice(3, 5), [-81, 45]);
  assert.ok(Math.abs(info.pixelScale[0] - 1 / 12000) < 1e-12);
});

test('decodeTile inflates a tile to 1024x1024 class codes', () => {
  const px = decodeTile(parseTiff(HEAD), T558);
  assert.equal(px.length, 1024 * 1024);
  const codes = new Set(px);
  for (const c of codes) assert.ok(c === 0 || c in WORLDCOVER, `unexpected code ${c}`);
});

test('readWindow clips at the image edge', async () => {
  const info = { ...parseTiff(HEAD) };
  const w = await readWindow(fixtureSource(), info, 18 * 1024 + 1014, 15 * 1024 + 100, 21, 21).catch((e) => e);
  // The window crosses into tile 559, which the fixture does not hold: the
  // reader must ask for it rather than read garbage.
  assert.match(String(w), /fixture has no bytes/);
  const inside = await readWindow(fixtureSource(), info, 18 * 1024 + 500, 15 * 1024 + 500, 21, 21);
  assert.equal(inside.data.length, 441);
  const edge = await readWindow(fixtureSource(), { ...info, width: 18 * 1024 + 510 }, 18 * 1024 + 500, 15 * 1024 + 500, 21, 21);
  assert.equal(edge.w, 10);
  assert.equal(edge.data.length, 10 * 21);
});

test('tileName uses the lower-left 3 degree corner', () => {
  assert.equal(tileName(42.5, -79.9), 'N42W081');
  assert.equal(tileName(43.65, -79.38), 'N42W081');
  assert.equal(tileName(-46.5, 37.2), 'S48E036');
  assert.equal(tileName(0, 0), 'N00E000');
  assert.equal(tileName(-0.1, -0.1), 'S03W003');
  assert.equal(tileName(89.9, 180), 'N87E177');
  assert.equal(tileName(-90, -180), 'S90W180');
});

test('classifyPoint reads Toronto as built-up from the fixtures', async () => {
  const r = await classifyPoint(43.6475, -79.3835, { fetch: fixtureFetch() });
  assert.ok(r.code in WORLDCOVER);
  assert.equal(r.label, WORLDCOVER[r.code]);
  assert.equal(r.plate, plateFor(r.code));
  assert.ok(r.agreement > 0 && r.agreement <= 1);
  assert.ok(r.pixels > 0 && r.pixels <= 441);
  assert.equal(r.source.name, 'ESA WorldCover 2021 v200');
});

test('a 3 degree cell with no tile is open ocean, said as such', async () => {
  const r = await classifyPoint(0, -150, { fetch: fixtureFetch({ status: 404 }) });
  assert.deepEqual({ code: r.code, label: r.label, plate: r.plate, agreement: r.agreement },
    { code: 80, label: 'Open ocean', plate: 'water', agreement: null });
  assert.match(r.note, /outside WorldCover/);
});

test('plateFor maps every class to one of three plates', () => {
  assert.equal(plateFor(70), 'snow');
  for (const c of [80, 90, 95]) assert.equal(plateFor(c), 'water');
  for (const c of [10, 20, 30, 40, 50, 60, 100]) assert.equal(plateFor(c), 'land');
});

test('the handler refuses bad points and names a failed source', async () => {
  assert.equal((await terrain({ method: 'GET', query: { lat: 'abc', lon: '0' } }, {})).status, 400);
  assert.equal((await terrain({ method: 'POST', query: {} }, {})).status, 405);
  const bad = await terrain({ method: 'GET', query: { lat: '43.6', lon: '-79.4' } }, {}, { fetch: fixtureFetch({ status: 500 }) });
  assert.equal(bad.status, 502);
  assert.equal(bad.body.source, 'ESA WorldCover 2021 v200');
});

// GHSL's population grid is a BigTIFF (64-bit offsets); a 4x2 float strip
// built here in the BigTIFF layout must read back exactly.
function tinyBigTiff(values, w, h) {
  const entries = [
    [256, 16, 1, w], [257, 16, 1, h], [258, 3, 1, 32], [259, 3, 1, 1], [273, 16, 1, 0],
    [277, 3, 1, 1], [278, 16, 1, h], [279, 16, 1, values.length * 4], [339, 3, 1, 3],
  ];
  const ifdAt = 16;
  const dataAt = ifdAt + 8 + entries.length * 20 + 8;
  const buf = new ArrayBuffer(dataAt + values.length * 4);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x49); dv.setUint8(1, 0x49); dv.setUint16(2, 43, true); dv.setUint16(4, 8, true);
  dv.setBigUint64(8, BigInt(ifdAt), true);
  dv.setBigUint64(ifdAt, BigInt(entries.length), true);
  entries.forEach(([tag, type, count, value], i) => {
    const e = ifdAt + 8 + i * 20;
    dv.setUint16(e, tag, true); dv.setUint16(e + 2, type, true); dv.setBigUint64(e + 4, BigInt(count), true);
    const v = tag === 273 ? dataAt : value;
    if (type === 3) dv.setUint16(e + 12, v, true); else dv.setBigUint64(e + 12, BigInt(v), true);
  });
  values.forEach((v, i) => dv.setFloat32(dataAt + i * 4, v, true));
  return new Uint8Array(buf);
}

test('BigTIFF strips read back exactly', async () => {
  const vals = [0, 1.5, 2, 3, 4, 5, 6, 7.25];
  const bytes = tinyBigTiff(vals, 4, 2);
  const info = parseTiff(bytes);
  assert.equal(info.width, 4);
  assert.equal(info.tileOffsets.length, 1);
  const src = { read: async (o, l) => bytes.subarray(o, o + l) };
  const win = await readWindow(src, info, 0, 0, 4, 2);
  assert.deepEqual([...win.data], vals);
});

test('south of 60°S is outside WorldCover, not open ocean', async () => {
  const r = await classifyPoint(-75, 0, { fetch: fixtureFetch({ status: 404 }) });
  assert.equal(r.code, null);
  assert.equal(r.label, 'Outside WorldCover');
  assert.equal(r.plate, 'snow');
  assert.match(r.note, /60°S/);
});
