// Air is read in the browser straight from Open-Meteo; light from the bundled
// atlas grid on the server. Both must refuse to show a number they did not
// get: too few hours of air data, or no atlas built yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchAir } from '../src/core/air.js';
import light from '../server/handlers/light.js';

const NOW = Date.parse('2026-10-10T12:30:00Z');

function hours(n, value, { from = NOW - 30 * 3600e3 } = {}) {
  const time = [];
  const pm = [];
  for (let i = 0; i < n; i++) {
    time.push(new Date(from + i * 3600e3).toISOString().slice(0, 16));
    pm.push(typeof value === 'function' ? value(i) : value);
  }
  return { hourly: { time, pm2_5: pm, pm10: pm.map((v) => v && v * 2), nitrogen_dioxide: pm.map(() => 10), ozone: pm.map(() => 50) } };
}
const stub = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });

test('PM2.5 is the mean of the last 24 hours up to now', async () => {
  // 48 hours from 30 h ago: hours 6..29 are the last 24 complete ones.
  const r = await fetchAir(43.6, -79.4, { fetch: stub(hours(48, (i) => (i >= 7 && i <= 30 ? 20 : 999))), now: NOW });
  assert.equal(r.pm25, 20);
  assert.equal(r.hours, 24);
  assert.equal(r.source.name, 'Open-Meteo Air Quality (CAMS)');
  assert.equal(r.tag, 'Modelled');
});

test('fewer than 12 usable hours is refused, not averaged', async () => {
  await assert.rejects(fetchAir(0, 0, { fetch: stub(hours(48, (i) => (i > 25 ? 10 : null))), now: NOW }), /Open-Meteo/);
});

test('a failed request names the source', async () => {
  await assert.rejects(fetchAir(0, 0, { fetch: stub({ error: true }, 500), now: NOW }), (e) => e.source === 'Open-Meteo Air Quality (CAMS)');
});

test('light without the atlas grid says not available', async () => {
  const r = await light({ method: 'GET', query: { lat: '43.6', lon: '-79.4' } }, {}, { grid: null });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'not-available');
  assert.match(r.body.source, /World Atlas/);
});

test('light with a grid gives the ratio to the natural sky and its grade', async () => {
  const grid = { sample: () => 0.174 * 2, meta: { source: 'atlas', url: 'u', license: 'CC BY-NC 4.0' } };
  const r = await light({ method: 'GET', query: { lat: '43.6', lon: '-79.4' } }, {}, { grid });
  assert.equal(r.status, 200);
  assert.ok(Math.abs(r.body.value - 2) < 1e-9);
  assert.equal(r.body.grade, 'Mildly poor'); // 2x natural: yellow
  assert.equal(r.body.tag, 'Modelled');
});

test('light outside the atlas is not-available, not a pristine sky', async () => {
  const grid = { sample: () => null, meta: { source: 'atlas', url: 'u', license: 'CC BY-NC 4.0' } };
  const r = await light({ method: 'GET', query: { lat: '-80', lon: '0' } }, {}, { grid });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'not-available');
});
