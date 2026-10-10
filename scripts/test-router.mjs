// The router is the one place a URL turns into a screen, so every state the
// app can be in must round-trip through it (reload, bookmark, Back).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchRoute } from '../src/core/router.js';

test('a scene URL gives the point and the type', () => {
  assert.deepEqual(matchRoute('#/at/43.65,-79.38/air'),
    { name: 'scene', params: { lat: 43.65, lon: -79.38, type: 'air' } });
});

test('a point URL gives the detect screen', () => {
  assert.deepEqual(matchRoute('#/at/-12.5,130'),
    { name: 'detect', params: { lat: -12.5, lon: 130 } });
});

test('the root is the globe', () => {
  assert.deepEqual(matchRoute('#/'), { name: 'globe', params: {} });
  assert.deepEqual(matchRoute(''), { name: 'globe', params: {} });
});

test('an unknown type or a bad point falls back to the globe with an error', () => {
  assert.equal(matchRoute('#/at/43,-79/radiation').name, 'globe');
  const bad = matchRoute('#/at/abc,999');
  assert.equal(bad.name, 'globe');
  assert.match(bad.params.error, /coordinates/i);
});

test('a malformed escape in the URL goes to the globe with an error', () => {
  const r = matchRoute('#/at/%ZZ,1');
  assert.equal(r.name, 'globe');
  assert.match(r.params.error, /coordinates/i);
});
