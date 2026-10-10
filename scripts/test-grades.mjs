// One five-word scale across five very different units; the band edges come
// from the spec (WHO for air and noise, Falchi for light, ours for litter)
// and are pinned at every edge so a later "tweak" shows up here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRADES, gradeFor } from '../src/core/grades.js';

const g = (k, v) => gradeFor(k, v).grade;

test('the five words, best first', () => {
  assert.deepEqual(GRADES, ['Good', 'Pretty good', 'Moderate', 'Mildly poor', 'Poor']);
});

test('air: WHO 2021 24-hour PM2.5 levels', () => {
  assert.equal(g('air', 15), 'Good');
  assert.equal(g('air', 15.01), 'Pretty good');
  assert.equal(g('air', 25), 'Pretty good');
  assert.equal(g('air', 37.5), 'Moderate');
  assert.equal(g('air', 50), 'Mildly poor');
  assert.equal(g('air', 50.1), 'Poor');
});

test('light: Falchi 2016 Table 1 levels (ratio to the natural sky)', () => {
  assert.equal(g('light', 0.01), 'Good'); // pristine: < 1 %
  assert.equal(g('light', 0.0101), 'Pretty good');
  assert.equal(g('light', 0.08), 'Pretty good'); // polluted, astronomically, from ~8 %
  assert.equal(g('light', 1.28), 'Moderate'); // yellow: winter Milky Way lost above this
  assert.equal(g('light', 5.12), 'Mildly poor'); // orange: summer Milky Way lost
  assert.equal(g('light', 5.13), 'Poor'); // red and up: past cone-vision threshold
});

test('litter: coverage %', () => {
  assert.equal(g('litter', 0.99), 'Good');
  assert.equal(g('litter', 1), 'Pretty good');
  assert.equal(g('litter', 3), 'Moderate');
  assert.equal(g('litter', 8), 'Mildly poor');
  assert.equal(g('litter', 15), 'Poor');
});

test('sound: dB(A) Lden', () => {
  assert.equal(g('sound', 44.9), 'Good');
  assert.equal(g('sound', 45), 'Pretty good');
  assert.equal(g('sound', 53), 'Moderate');
  assert.equal(g('sound', 60), 'Mildly poor');
  assert.equal(g('sound', 68), 'Poor');
});

test('index is the position in GRADES', () => {
  assert.equal(gradeFor('sound', 70).index, 4);
  assert.equal(gradeFor('air', 1).index, 0);
});
