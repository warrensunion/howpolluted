// Which stars the Light scene keeps comes from one published relation, not
// taste: the zenith sky brightness (natural 22.0 mag/arcsec², brightened by
// the atlas ratio) to the naked-eye limiting magnitude (Schaefer 1990, in
// Clark's form). These pin the curve at known points.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyBrightness, limitingMagnitude } from '../src/core/sky-math.js';

test('a pristine sky is 22.0 mag/arcsec² and shows stars to about 6.6', () => {
  assert.equal(skyBrightness(0), 22);
  assert.ok(Math.abs(limitingMagnitude(0) - 6.62) < 0.02);
});

test('ten times the natural sky leaves stars to about 5.1', () => {
  assert.ok(Math.abs(skyBrightness(10) - 19.4) < 0.01);
  assert.ok(Math.abs(limitingMagnitude(10) - 5.07) < 0.03);
});

test('brighter skies always show fewer stars', () => {
  let prev = Infinity;
  for (const r of [0, 0.01, 0.08, 0.5, 1.28, 5.12, 20, 50]) {
    const m = limitingMagnitude(r);
    assert.ok(m < prev);
    prev = m;
  }
});
