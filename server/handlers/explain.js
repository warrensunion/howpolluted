// GET /api/explain -> { enabled }; POST /api/explain -> two or three plain
// sentences about a result, from Gemini. Server-only so the key never reaches
// a browser (it travels in a header, never the URL). The model gets only the
// result and its inputs, the point rounded to 2 decimals (~1 km), and is told
// to add no numbers and to keep an estimate an estimate.
import { json, badRequest } from '../http.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const TYPES = ['litter', 'water', 'air', 'light', 'sound'];
const TAGS = ['Measured', 'Modelled', 'Estimate'];

const SYSTEM = `You explain one pollution reading from the HowPolluted app to a curious member of the public.
Write 2 or 3 short sentences in plain English. No lists, no headings.
Use only the numbers you are given; never add, invent or convert numbers.
If the tag is "Estimate", say it is an estimate built from the listed inputs, not a measurement.
If the tag is "Modelled", say it comes from a model, not a sensor at this exact spot.
Say which input mattered most when inputs are given. Do not give health or legal advice.`;

const clip = (s, n) => String(s ?? '').slice(0, n);

function validate(b) {
  if (!b || typeof b !== 'object') return null;
  if (!TYPES.includes(b.type) || !TAGS.includes(b.tag)) return null;
  if (Array.isArray(b.inputs) && b.inputs.some((i) => !i || typeof i !== 'object')) return null;
  if (typeof b.value !== 'number' || !Number.isFinite(b.value)) return null;
  const lat = Number(b.place?.lat);
  const lon = Number(b.place?.lon);
  return {
    type: b.type,
    value: b.value,
    unit: clip(b.unit, 24),
    grade: clip(b.grade, 24),
    tag: b.tag,
    inputs: (Array.isArray(b.inputs) ? b.inputs : []).slice(0, 8).filter((i) => i && typeof i === 'object').map((i) => ({
      label: clip(i.label, 40), value: clip(i.display, 40), effect: Number.isFinite(i.effect) ? Math.round(i.effect * 100) / 100 : null,
    })),
    place: Number.isFinite(lat) && Number.isFinite(lon) ? { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 } : null,
  };
}

// It spends Warren's Gemini quota, so it is guarded: same-origin requests
// only, at most PER_IP new explanations per caller per window, and identical
// readings are answered from a cache without a new call.
const WINDOW_MS = 10 * 60 * 1000;
const PER_IP = 10;
const hits = new Map(); // ip -> timestamps
const answers = new Map(); // reading -> { text, model }

function allow(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= PER_IP) { hits.set(ip, list); return false; }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return true;
}

export default async function explain({ method, body, ip = 'local', headers = {} }, env, deps = {}) {
  const key = env.GEMINI_API_KEY;
  if (method === 'GET') return json(200, { enabled: !!key });
  if (method !== 'POST') return json(405, { error: 'method' });
  if (!key) return json(404, { error: 'off' });
  const site = headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return json(403, { error: 'forbidden', message: 'Explanations are only for this site.' });
  const r = validate(body);
  if (!r) return badRequest('Send type, value, tag, and optionally unit, grade, inputs and place.');
  const cacheKey = JSON.stringify(r);
  if (answers.has(cacheKey)) return json(200, answers.get(cacheKey));
  if (!allow(ip)) return json(429, { error: 'rate', source: 'HowPolluted', message: 'Too many explanations for now. Try again in a few minutes.' }, { 'Retry-After': '600' });
  const model = env.EXPLAIN_MODEL || 'gemini-3.5-flash-lite';
  const { fetch: fetchImpl = fetch } = deps;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetchImpl(`${API}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: `Reading (JSON): ${JSON.stringify(r)}` }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 220 },
      }),
      signal: ctl.signal,
    });
    if (!res.ok) return json(502, { error: 'source', source: 'Gemini', message: `Gemini answered ${res.status}` });
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    if (!text) return json(502, { error: 'source', source: 'Gemini', message: 'Gemini sent no text' });
    if (answers.size > 1000) answers.clear();
    answers.set(cacheKey, { text, model });
    return json(200, { text, model });
  } catch (err) {
    return json(502, { error: 'source', source: 'Gemini', message: err.name === 'AbortError' ? 'Gemini timed out' : 'Gemini could not be reached' });
  } finally {
    clearTimeout(timer);
  }
}
