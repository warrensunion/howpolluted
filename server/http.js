// Every /api route is a pure handler ({ method, query, body }, env) ->
// { status, body }, so Node tests call it directly and the same code runs as
// Vite dev middleware and as a Vercel function. The two adapters live here.

export function json(status, body, headers = {}) {
  return { status, body, headers };
}

export function badRequest(message) {
  return json(400, { error: 'bad-request', message });
}

export function readPoint(query) {
  const lat = Number(query.lat);
  const lon = Number(query.lon);
  if (query.lat === undefined || query.lon === undefined || query.lat === '' || query.lon === '') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export async function withTimeout(fetchImpl, url, init = {}, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

function send(res, out) {
  res.statusCode = out.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v);
  res.end(JSON.stringify(out.body));
}

async function readBody(req, limit) {
  // Vercel pre-parses JSON through a getter that throws on bad JSON.
  try {
    if (req.body !== undefined) return JSON.stringify(req.body).length > limit ? Symbol.for('too-big') : req.body;
  } catch {
    return Symbol.for('bad-json');
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) return Symbol.for('too-big');
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return undefined;
  try { return JSON.parse(text); } catch { return Symbol.for('bad-json'); }
}

export function toNode(handler, { bodyLimit = 8192 } = {}) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      const query = Object.fromEntries(url.searchParams);
      let body;
      if (req.method === 'POST') {
        body = await readBody(req, bodyLimit);
        if (body === Symbol.for('too-big')) return send(res, json(413, { error: 'too-large' }));
        if (body === Symbol.for('bad-json')) return send(res, badRequest('Body is not JSON.'));
      }
      // The caller's address: Vercel's edge sets x-real-ip / x-forwarded-for
      // (first hop); locally it is the socket. Used only for rate limits.
      const fwd = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const ip = fwd || req.socket?.remoteAddress || 'local';
      send(res, await handler({ method: req.method, query, body, ip, headers: req.headers }, process.env));
    } catch (err) {
      console.error('[api]', err);
      send(res, json(500, { error: 'server', message: 'Something went wrong on our side.' }));
    }
  };
}
