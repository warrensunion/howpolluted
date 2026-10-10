// Roads, railways, coastline and airports round a point, from OpenStreetMap
// through the public Overpass API, turned into the densities and distances
// the estimates use. One query per request; a second instance is tried once
// if the first is busy, then the inputs are reported missing (never zeroed).
import { SourceError } from './worldcover.js';

export const SOURCE = {
  name: 'OpenStreetMap (Overpass API)',
  url: 'https://www.openstreetmap.org/copyright',
  license: 'ODbL 1.0',
};

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const MAJOR = /^(motorway|trunk|primary|secondary)(_link)?$/;
const RAIL = 'rail|light_rail|tram|subway';
const COAST_SEARCH_M = 2000;
const AIRPORT_SEARCH_M = 8000;

export function overpassQuery(lat, lon, radiusM) {
  const at = `${lat},${lon}`;
  return `[out:json][timeout:20];
(
  way(around:${radiusM},${at})[highway~"^(${ROADS})$"];
  way(around:${radiusM},${at})[railway~"^(${RAIL})$"];
  way(around:${COAST_SEARCH_M},${at})[natural=coastline];
);
out geom qt;
nwr(around:${AIRPORT_SEARCH_M},${at})[aeroway=aerodrome][iata];
out center qt;`;
}

const R = 6371.0088;
const toRad = (d) => (d * Math.PI) / 180;
export function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

// Distance from p to segment ab, in a local flat projection round p - exact
// enough at the 2 km this is used for.
function segmentKm(p, a, b) {
  const kx = 111.32 * Math.cos(toRad(p.lat));
  const ky = 110.57;
  const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * ky;
  const bx = (b.lon - p.lon) * kx, by = (b.lat - p.lat) * ky;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

// Overpass returns whole ways that touch the circle; only the segments whose
// midpoint lies inside it count toward the density.
export function measureOsm(data, lat, lon, radiusM) {
  const here = { lat, lon };
  const rKm = radiusM / 1000;
  const areaKm2 = Math.PI * rKm * rKm;
  let road = 0;
  let major = 0;
  let rail = 0;
  let coastKm = Infinity;
  let airportKm = Infinity;
  for (const el of data.elements || []) {
    const t = el.tags || {};
    if (t.aeroway === 'aerodrome') {
      const c = el.center || (el.lat !== undefined ? { lat: el.lat, lon: el.lon } : null);
      if (c) airportKm = Math.min(airportKm, haversineKm(here, c));
      continue;
    }
    const g = el.geometry;
    if (!g || g.length < 2) continue;
    if (t.natural === 'coastline') {
      // To the nearest point on the line, not the nearest vertex: OSM
      // coastline vertices can be a kilometre apart along a straight beach.
      for (let i = 1; i < g.length; i++) coastKm = Math.min(coastKm, segmentKm(here, g[i - 1], g[i]));
      continue;
    }
    let len = 0;
    for (let i = 1; i < g.length; i++) {
      const mid = { lat: (g[i - 1].lat + g[i].lat) / 2, lon: (g[i - 1].lon + g[i].lon) / 2 };
      if (haversineKm(here, mid) <= rKm) len += haversineKm(g[i - 1], g[i]);
    }
    if (t.highway) {
      road += len;
      if (MAJOR.test(t.highway)) major += len;
    } else if (t.railway) {
      rail += len;
    }
  }
  return {
    roadDensity: road / areaKm2,
    majorRoadDensity: major / areaKm2,
    railDensity: rail / areaKm2,
    coastKm,
    airportKm,
    areaKm2,
  };
}

// One deadline for all mirrors (18 s), each try at most 9 s, so the whole
// estimate stays well inside the function's 30 s and a slow day reads as
// "Overpass timed out", not a platform 504.
export async function fetchOsm(lat, lon, radiusM, { fetch: fetchImpl = fetch, timeoutMs = 9000, deadlineMs = 18000 } = {}) {
  const body = `data=${encodeURIComponent(overpassQuery(lat, lon, radiusM))}`;
  const end = Date.now() + deadlineMs;
  let last = 'OpenStreetMap could not be reached';
  for (const url of ENDPOINTS) {
    const left = end - Date.now();
    if (left <= 50) { last = 'OpenStreetMap (Overpass) timed out'; break; }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.min(timeoutMs, left));
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'HowPolluted/0.1 (portfolio project)' },
        body,
        signal: ctl.signal,
      });
      if (res.ok) {
        const data = await res.json();
        // Overpass under load answers 200 with a runtime-error remark and
        // missing elements: that is a failure, not a place with no roads.
        if (/runtime (error|remark)/i.test(data.remark || '')) { last = 'OpenStreetMap (Overpass) timed out'; continue; }
        return measureOsm(data, lat, lon, radiusM);
      }
      last = res.status === 429 || res.status === 504 ? 'OpenStreetMap (Overpass) is busy' : `Overpass answered ${res.status}`;
    } catch (err) {
      last = err.name === 'AbortError' ? 'OpenStreetMap (Overpass) timed out' : 'OpenStreetMap could not be reached';
    } finally {
      clearTimeout(timer);
    }
  }
  throw new SourceError(SOURCE.name, last);
}
