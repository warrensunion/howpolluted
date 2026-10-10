// People type coordinates every way there is; the input box and the URL
// share one parser so both accept the same things and refuse the same things.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAt, formatAt } from '../src/core/coords.js';

test('comma, space and hemisphere-letter forms parse', () => {
  assert.deepEqual(parseAt('43.65,-79.38'), { lat: 43.65, lon: -79.38 });
  assert.deepEqual(parseAt(' 43.65  -79.38 '), { lat: 43.65, lon: -79.38 });
  assert.deepEqual(parseAt('43.65N 79.38W'), { lat: 43.65, lon: -79.38 });
  assert.deepEqual(parseAt('33.9° S, 151.2° E'), { lat: -33.9, lon: 151.2 });
});

test('out of range or junk is refused', () => {
  assert.equal(parseAt('abc,999'), null);
  assert.equal(parseAt('90.1,0'), null);
  assert.equal(parseAt('0,180.5'), null);
  assert.equal(parseAt(''), null);
  assert.equal(parseAt('12'), null);
});

test('the edges are allowed', () => {
  assert.deepEqual(parseAt('-90,-180'), { lat: -90, lon: -180 });
  assert.deepEqual(parseAt('90,180'), { lat: 90, lon: 180 });
});

test('formatAt writes four decimals', () => {
  assert.equal(formatAt({ lat: 43.65, lon: -79.38 }), '43.6500,-79.3800');
});
