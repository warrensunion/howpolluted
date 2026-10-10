// Air quality, fetched by the browser straight from Open-Meteo (no key, CORS
// open), so it needs no server. Open-Meteo's air data is the CAMS model, not a
// station, so the card tags it Modelled. The number is PM2.5 averaged over the
// last 24 hours, the period WHO's 24-hour guideline (and our grade) is for.
export const AIR_SOURCE = {
  name: 'Open-Meteo Air Quality (CAMS)',
  url: 'https://open-meteo.com/en/docs/air-quality-api',
  license: 'CC BY 4.0',
};
const URL_BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const MIN_HOURS = 12;

const fail = (message) => Object.assign(new Error(message), { source: AIR_SOURCE.name });

function mean(values) {
  const ok = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
}

export async function fetchAir(lat, lon, { fetch: fetchImpl = fetch, now = Date.now(), timeoutMs = 8000 } = {}) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: 'pm2_5,pm10,nitrogen_dioxide,ozone',
    past_days: '1',
    forecast_days: '1',
    timezone: 'GMT',
  });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let data;
  try {
    const res = await fetchImpl(`${URL_BASE}?${q}`, { signal: ctl.signal });
    if (!res.ok) throw fail(`Open-Meteo answered ${res.status}`);
    data = await res.json();
  } catch (err) {
    if (err.source) throw err;
    throw fail(err.name === 'AbortError' ? 'Open-Meteo timed out' : 'Open-Meteo could not be reached');
  } finally {
    clearTimeout(timer);
  }
  const h = data?.hourly;
  if (!h?.time?.length) throw fail('Open-Meteo sent no hourly data');
  const idx = [];
  h.time.forEach((t, i) => {
    const ms = Date.parse(`${t}Z`);
    if (ms <= now && ms > now - 24 * 3600e3) idx.push(i);
  });
  const pick = (arr) => idx.map((i) => arr?.[i]);
  const pmHours = pick(h.pm2_5).filter((v) => typeof v === 'number');
  if (pmHours.length < MIN_HOURS) throw fail(`Open-Meteo has only ${pmHours.length} of the last 24 hours here`);
  const round = (v) => (v === null ? null : Math.round(v * 10) / 10);
  return {
    pm25: round(mean(pmHours)),
    pm10: round(mean(pick(h.pm10))),
    no2: round(mean(pick(h.nitrogen_dioxide))),
    o3: round(mean(pick(h.ozone))),
    hours: pmHours.length,
    tag: 'Modelled',
    source: AIR_SOURCE,
  };
}
