// Draws the globe's texture from Natural Earth's coastlines (public domain) in
// the reference's illustrated style - paper land with an ink coastline, a
// slate sea with the old-map ripple lines that follow the coast - instead of a
// satellite photo, which would fight the flat, inked art of every scene. It is
// a map, so it is drawn from data, not generated.
//
//   node scripts/build-globe.mjs   (needs data-src/ne/*.geojson, see CLAUDE.md)
// -> public/globe/earth-4k.webp (4096x2048), earth-2k.webp, and
//    public/globe/land-mask.png (1024x512, white land) for the fallback map.
import { chromium } from 'playwright';
import fs from 'node:fs';

const land = JSON.parse(fs.readFileSync('data-src/ne/ne_50m_land.geojson', 'utf8'));
const lakes = JSON.parse(fs.readFileSync('data-src/ne/ne_50m_lakes.geojson', 'utf8'));
const strip = (fc) => fc.features.map((f) => f.geometry);

const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ land, lakes }) => {
  const PAL = {
    sea: '#5f6680', seaDeep: '#565d77', ripple: '#7a82a0', paper: '#f1ece4',
    paperShade: '#e6dfd3', ink: '#2b2d3a', ice: '#f7f4ef',
  };
  function draw(W, H, { mask = false } = {}) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const X = (lon) => ((lon + 180) / 360) * W;
    const Y = (lat) => ((90 - lat) / 180) * H;
    const path = (geoms) => {
      const p = new Path2D();
      for (const geom of geoms) {
        const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
        for (const poly of polys) for (const ring of poly) {
          ring.forEach(([lon, lat], i) => (i ? p.lineTo(X(lon), Y(lat)) : p.moveTo(X(lon), Y(lat))));
          p.closePath();
        }
      }
      return p;
    };
    const L = path(land);
    const K = path(lakes);
    if (mask) {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#fff'; g.fill(L, 'evenodd');
      g.fillStyle = '#000'; g.fill(K, 'evenodd');
      return c.toDataURL('image/png');
    }
    const s = W / 4096;
    // Sea: flat slate with faint horizontal hatching (the reference's water).
    g.fillStyle = PAL.sea; g.fillRect(0, 0, W, H);
    g.strokeStyle = PAL.seaDeep; g.lineWidth = 1.2 * s;
    for (let y = 0; y < H; y += 7 * s) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    // Coast ripples: the coastline stroked wide, fading outward, under the land.
    g.lineJoin = 'round';
    for (let k = 5; k >= 1; k--) {
      g.strokeStyle = PAL.ripple; g.globalAlpha = 0.18 + 0.12 * (5 - k) / 4;
      g.lineWidth = k * 9 * s;
      g.stroke(L);
      g.globalAlpha = 1; g.strokeStyle = PAL.sea; g.lineWidth = k * 9 * s - 3 * s; g.stroke(L);
    }
    // Land: paper, a touch darker toward the poles, then lakes, then ink.
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, PAL.ice); grad.addColorStop(0.12, PAL.paper); grad.addColorStop(0.5, PAL.paper);
    grad.addColorStop(0.88, PAL.paper); grad.addColorStop(1, PAL.ice);
    g.fillStyle = grad; g.fill(L, 'evenodd');
    // Stipple, clipped to land: the reference's paper is never flat.
    g.save(); g.clip(L, 'evenodd');
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    g.fillStyle = PAL.paperShade;
    for (let i = 0; i < 260000 * s * s; i++) g.fillRect(rnd() * W, rnd() * H, 1.6 * s, 1.6 * s);
    g.restore();
    g.fillStyle = PAL.sea; g.fill(K, 'evenodd');
    g.strokeStyle = PAL.ink; g.lineWidth = 2.2 * s;
    g.stroke(L); g.lineWidth = 1.4 * s; g.stroke(K);
    return c.toDataURL('image/webp', 0.9);
  }
  return { k4: draw(4096, 2048), k2: draw(2048, 1024), mask: draw(1024, 512, { mask: true }) };
}, { land: strip(land), lakes: strip(lakes) });

fs.mkdirSync('public/globe', { recursive: true });
const save = (name, url) => fs.writeFileSync(`public/globe/${name}`, Buffer.from(url.split(',')[1], 'base64'));
save('earth-4k.webp', out.k4);
save('earth-2k.webp', out.k2);
save('land-mask.png', out.mask);
for (const f of fs.readdirSync('public/globe')) console.log(f, fs.statSync(`public/globe/${f}`).size);
await browser.close();
