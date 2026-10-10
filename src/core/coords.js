// One parser for the lat/long box and the URL, so a point that can be typed
// can be bookmarked and the other way round. Hemisphere letters flip the sign
// so "79.38W" and "-79.38" mean the same place.

const NUM = String.raw`([+-]?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?`;
const PAIR = new RegExp(`^\\s*${NUM}\\s*[,;\\s]\\s*${NUM}\\s*$`, 'i');

export function parseAt(text) {
  const m = PAIR.exec(String(text ?? ''));
  if (!m) return null;
  let lat = Number(m[1]);
  let lon = Number(m[3]);
  const h1 = m[2]?.toUpperCase();
  const h2 = m[4]?.toUpperCase();
  if (h1 === 'E' || h1 === 'W' || h2 === 'N' || h2 === 'S') return null;
  if (h1 === 'S') lat = -Math.abs(lat);
  if (h1 === 'N') lat = Math.abs(lat);
  if (h2 === 'W') lon = -Math.abs(lon);
  if (h2 === 'E') lon = Math.abs(lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export function formatAt({ lat, lon }) {
  return `${lat.toFixed(4)},${lon.toFixed(4)}`;
}
