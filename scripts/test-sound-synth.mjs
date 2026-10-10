// The soundscape's loudness rules are pure: a layer the estimate gave no
// share stays silent, and louder estimates always play louder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levels, masterGain } from '../src/screens/scene/sound-synth.js';

test('a layer with no share is silent at every moment', () => {
  const shares = { major: 0.6, minor: 0.4, rail: 0, airport: 0, pop: 0 };
  for (let t = 0; t < 60; t += 0.37) {
    const L = levels(t, shares);
    assert.equal(L.rail, 0);
    assert.equal(L.airport, 0);
    assert.equal(L.pop, 0);
    assert.ok(L.major > 0);
  }
});

test('louder estimates play louder, within a safe range', () => {
  let prev = -1;
  for (let db = 30; db <= 80; db += 5) {
    const g = masterGain(db);
    assert.ok(g > prev && g <= 0.46);
    prev = g;
  }
});
