// The bundled grids (population, sky brightness) are the estimates' inputs;
// a mistake in their encoding would move every number on every card, so the
// round trip and the edges are pinned here, plus two real places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { encodeGrid, decodeGrid, loadGrid } from '../server/lib/grid.js';

const meta = { name: 't', w: 4, h: 2, west: -180, north: 90, step: 90, source: 'test', license: 'none' };

test('encode then decode keeps values within 0.5%', () => {
  const values = Float32Array.from([0, 1, 10, 100, 1000, 10000, 50000, 3.5]);
  const { header, body } = encodeGrid(values, meta);
  const g = decodeGrid(header, body);
  const lats = [45, 45, 45, 45, -45, -45, -45, -45];
  const lons = [-135, -45, 45, 135, -135, -45, 45, 135];
  values.forEach((v, i) => {
    const got = g.sample(lats[i], lons[i]);
    if (v === 0) assert.equal(got, 0);
    else assert.ok(Math.abs(got - v) / v < 0.005, `${v} -> ${got}`);
  });
});

test('sample handles the edges of the world', () => {
  const values = Float32Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const g = decodeGrid(...Object.values(encodeGrid(values, meta)));
  assert.ok(Math.abs(g.sample(90, -180) - 1) < 0.01);
  assert.ok(Math.abs(g.sample(-90, 180) - 8) < 0.05);
  assert.ok(Math.abs(g.sample(0, 0) - 7) < 0.05); // lat 0 is the first row of the south half
  assert.equal(g.sample(NaN, 0), null);
});

const hasPop = fs.existsSync(new URL('../data/pop.json', import.meta.url));
test('real population grid: Toronto is dense, the mid-Pacific is empty', { skip: !hasPop && 'data/pop not built' }, () => {
  const pop = loadGrid('pop');
  assert.ok(pop.sample(43.65, -79.38) > 1000, `Toronto ${pop.sample(43.65, -79.38)}`);
  assert.equal(pop.sample(0, -150), 0);
  assert.equal(pop.meta.license, 'CC BY 4.0');
});

test('cells with no data sample as null, not zero', () => {
  const values = Float32Array.from([NaN, 1, 2, 3, 4, 5, 6, 7]);
  const g = decodeGrid(...Object.values(encodeGrid(values, meta)));
  assert.equal(g.sample(45, -135), null);
  assert.equal(encodeGrid(Float32Array.from([0, 0, 0, 0, 0, 0, 0, 0]), meta).header.nodataValue, 65535);
});
