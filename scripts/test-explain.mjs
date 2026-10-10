// The one AI call. The key must never leave the server, the point sent out is
// rounded to ~1 km, and with no key the feature is simply absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import explain from '../server/handlers/explain.js';

const BODY = { type: 'litter', value: 4.2, unit: '%', grade: 'Moderate', tag: 'Estimate',
  inputs: [{ label: 'Road density', display: '12 km/km²', effect: 1.1 }], place: { lat: 43.653226, lon: -79.383184 } };
const KEY = 'test-key-123';

function gemini(captured, { status = 200, text = 'Plain words.' } = {}) {
  return async (url, init) => {
    captured.url = url;
    captured.init = init;
    captured.body = JSON.parse(init.body);
    if (status !== 200) return new Response('{}', { status });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
  };
}

test('no key: GET says disabled and POST is 404', async () => {
  assert.deepEqual((await explain({ method: 'GET', query: {} }, {})).body, { enabled: false });
  assert.equal((await explain({ method: 'POST', query: {}, body: BODY }, {})).status, 404);
});

test('with a key: GET says enabled', async () => {
  assert.deepEqual((await explain({ method: 'GET', query: {} }, { GEMINI_API_KEY: KEY })).body, { enabled: true });
});

test('the point is rounded to 2 decimals before it leaves', async () => {
  const cap = {};
  const r = await explain({ method: 'POST', query: {}, body: { ...BODY, value: 100 } }, { GEMINI_API_KEY: KEY }, { fetch: gemini(cap) });
  assert.equal(r.status, 200);
  assert.equal(r.body.text, 'Plain words.');
  const sent = JSON.stringify(cap.body);
  assert.ok(sent.includes('43.65') && sent.includes('-79.38'));
  assert.ok(!sent.includes('43.653226') && !sent.includes('43.653'));
});

test('the key goes in a header, never in the URL or the reply', async () => {
  const cap = {};
  const r = await explain({ method: 'POST', query: {}, body: { ...BODY, value: 101 } }, { GEMINI_API_KEY: KEY }, { fetch: gemini(cap) });
  assert.ok(!cap.url.includes(KEY));
  assert.equal(cap.init.headers['x-goog-api-key'], KEY);
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test('the prompt keeps an estimate an estimate', async () => {
  const cap = {};
  await explain({ method: 'POST', query: {}, body: { ...BODY, value: 102 } }, { GEMINI_API_KEY: KEY }, { fetch: gemini(cap) });
  assert.match(JSON.stringify(cap.body), /estimate/i);
});

test('Gemini failing is a 502 that names it; a malformed body is a 400', async () => {
  const bad = await explain({ method: 'POST', query: {}, body: { ...BODY, value: 103 } }, { GEMINI_API_KEY: KEY }, { fetch: gemini({}, { status: 500 }) });
  assert.equal(bad.status, 502);
  assert.equal(bad.body.source, 'Gemini');
  assert.equal((await explain({ method: 'POST', query: {}, body: { type: 'x' } }, { GEMINI_API_KEY: KEY })).status, 400);
});

test('a body over 8 KB is refused with 413 before any handler runs', async () => {
  const { toNode } = await import('../server/http.js');
  const { Readable } = await import('node:stream');
  let called = false;
  const req = Readable.from([Buffer.alloc(9000, 'a')]);
  Object.assign(req, { method: 'POST', url: '/api/explain' });
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await toNode(async () => { called = true; return { status: 200, body: {} }; })(req, res);
  assert.equal(res.statusCode, 413);
  assert.equal(called, false);
});

test('explain is rate limited per caller', async () => {
  const cap = {};
  let last;
  for (let i = 0; i < 12; i++) {
    last = await explain({ method: 'POST', query: {}, body: { ...BODY, value: 4.2 + i }, ip: '9.9.9.9' }, { GEMINI_API_KEY: KEY }, { fetch: gemini(cap) });
  }
  assert.equal(last.status, 429);
});

test('a null input is a 400, not a crash', async () => {
  const r = await explain({ method: 'POST', query: {}, body: { ...BODY, inputs: [null] } }, { GEMINI_API_KEY: KEY }, { fetch: gemini({}) });
  assert.equal(r.status, 400);
});
