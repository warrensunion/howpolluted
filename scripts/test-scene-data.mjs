// Every scene ends on one card, fed by one Result. These pin what the card
// gets for each kind, and that a failed source becomes an error with its
// name - never a number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadResult } from '../src/screens/scene/data.js';

const TERRAIN = { code: 50, label: 'Built-up', plate: 'land', agreement: 0.86, pixels: 441, source: { name: 'ESA WorldCover 2021 v200', url: 'u', license: 'CC BY 4.0' } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

function router(routes) {
  return async (url) => {
    for (const [pattern, reply] of routes) if (String(url).includes(pattern)) return typeof reply === 'function' ? reply(url) : reply;
    throw new Error(`no stub for ${url}`);
  };
}

test('litter: estimate + terrain plate', async () => {
  const r = await loadResult('litter', 43.65, -79.38, { fetch: router([
    ['/api/terrain', () => json(TERRAIN)],
    ['/api/estimate', () => json({ kind: 'litter', tag: 'Estimate', value: 4.2, unit: '%', grade: 'Moderate', inputs: [], missing: [], failed: [], confidence: 'high', sources: [] })],
  ]) });
  assert.equal(r.value, 4.2);
  assert.equal(r.tag, 'Estimate');
  assert.equal(r.plate, 'land');
  assert.equal(r.terrain.label, 'Built-up');
  assert.equal(r.error, undefined);
});

test('water always uses the water plate', async () => {
  const r = await loadResult('water', 43.65, -79.38, { fetch: router([
    ['/api/terrain', () => json(TERRAIN)],
    ['/api/estimate', () => json({ kind: 'litter', tag: 'Estimate', value: 1.1, unit: '%', grade: 'Pretty good', inputs: [], missing: [], failed: [], confidence: 'high', sources: [] })],
  ]) });
  assert.equal(r.plate, 'water');
  assert.equal(r.kind, 'water');
});

test('air failing becomes an error naming Open-Meteo, with no value', async () => {
  const r = await loadResult('air', 43.65, -79.38, { fetch: router([
    ['/api/terrain', () => json(TERRAIN)],
    ['air-quality-api.open-meteo.com', () => json({}, 500)],
  ]) });
  assert.equal(r.value, undefined);
  assert.match(r.error.source, /Open-Meteo/);
});

test('light not available is an error naming the atlas', async () => {
  const r = await loadResult('light', 43.65, -79.38, { fetch: router([
    ['/api/terrain', () => json(TERRAIN)],
    ['/api/light', () => json({ error: 'not-available', source: 'The New World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016)', message: 'not added yet' }, 503)],
  ]) });
  assert.equal(r.value, undefined);
  assert.equal(r.error.kind, 'not-available');
  assert.equal(r.plate, 'night-city');
});

test('terrain failing still lets air show, on the land plate, noting it', async () => {
  const now = Date.parse('2026-10-10T12:00:00Z');
  const hours = Array.from({ length: 30 }, (_, i) => new Date(now - (29 - i) * 3600e3).toISOString().slice(0, 13) + ':00');
  const r = await loadResult('air', 43.65, -79.38, { now, fetch: router([
    ['/api/terrain', () => json({ error: 'source', source: 'ESA WorldCover 2021 v200', message: 'down' }, 502)],
    ['air-quality-api.open-meteo.com', () => json({ hourly: { time: hours, pm2_5: hours.map(() => 30), pm10: hours.map(() => 40), nitrogen_dioxide: hours.map(() => 9), ozone: hours.map(() => 50) } })],
  ]) });
  assert.equal(r.value, 30);
  assert.equal(r.grade, 'Moderate');
  assert.equal(r.plate, 'land');
  assert.match(r.notes.join(' '), /WorldCover/);
});
