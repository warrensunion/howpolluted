// Turns ChatGPT's originals (art-src/gen/) into the app's assets
// (public/art/), in a browser canvas through Playwright so no image library
// is needed:
//  - plates and textures: resized (2560 / 1280 long side, or as given), WebP;
//  - layers on a flat magenta key (foreground frames, smog): magenta keyed to
//    alpha with a soft edge, the magenta spill pulled out of the edge pixels
//    (decontamination - a pink fringe is what makes a cut-out look pasted
//    on), a 1 px alpha erode, trimmed, WebP;
//  - sprite sheets: keyed the same way, then split into one sprite per
//    connected blob, each trimmed, with its anchor (bottom-centre of the
//    opaque pixels - where it touches the ground) measured, not guessed.
// Writes public/art/manifest.json: { file: { w, h, anchor: [x, y], kind } }.
//
//   node art-src/tools/cutout.mjs            (everything in JOBS below)
//   node art-src/tools/cutout.mjs --check    (also renders every output on
//                                             white and on black into art-src/check/)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const GEN = 'art-src/gen';
const OUT = 'public/art';
const CHECK = process.argv.includes('--check');

const JOBS = [
  { src: 'plate-land', kind: 'plate' },
  { src: 'plate-snow', kind: 'plate' },
  { src: 'plate-water', kind: 'plate' },
  { src: 'plate-night-city', kind: 'plate' },
  { src: 'fx-oil', kind: 'texture', size: 1024 },
  { src: 'fx-chemical', kind: 'texture', size: 1024 },
  { src: 'fg-land', kind: 'layer' },
  { src: 'fg-snow', kind: 'layer' },
  { src: 'fg-water', kind: 'layer' },
  { src: 'smog-1', kind: 'layer' },
  { src: 'smog-2', kind: 'layer' },
  { src: 'trash-sheet-1', kind: 'sheet', prefix: 'trash/a' },
  { src: 'trash-sheet-2', kind: 'sheet', prefix: 'trash/b' },
];

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<body></body>');
const manifest = fs.existsSync(`${OUT}/manifest.json`) ? JSON.parse(fs.readFileSync(`${OUT}/manifest.json`, 'utf8')) : {};

function save(rel, dataUrl) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
  return file;
}

for (const job of JOBS) {
  const srcFile = path.join(GEN, `${job.src}.png`);
  if (!fs.existsSync(srcFile)) { console.log('missing', srcFile); continue; }
  const data = 'data:image/png;base64,' + fs.readFileSync(srcFile).toString('base64');
  const res = await page.evaluate(async ({ data, job }) => {
    const img = new Image();
    img.src = data;
    await img.decode();
    const W = img.width, H = img.height;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const out = [];
    const webp = (canvas, q = 0.88) => canvas.toDataURL('image/webp', q);
    const resized = (src, long) => {
      const k = Math.min(1, long / Math.max(src.width, src.height));
      const r = document.createElement('canvas');
      r.width = Math.round(src.width * k); r.height = Math.round(src.height * k);
      const rg = r.getContext('2d');
      rg.imageSmoothingQuality = 'high';
      rg.drawImage(src, 0, 0, r.width, r.height);
      return r;
    };

    if (job.kind === 'plate' || job.kind === 'texture') {
      // The horizon, measured: the first row (from 25% down) from which the
      // rows stay close to the colour of the bottom third of the plate - the
      // top of the ground or the water, under any hills on the skyline.
      // Scenes put their ground band below it.
      let horizon = null;
      if (job.kind === 'plate') {
        const px = g.getImageData(0, 0, W, H).data;
        const rows = [];
        for (let y = 0; y < H; y++) {
          let r = 0, gg = 0, b = 0;
          for (let x = 0; x < W; x += 4) { const i = (y * W + x) * 4; r += px[i]; gg += px[i + 1]; b += px[i + 2]; }
          const n = Math.ceil(W / 4);
          rows.push([r / n, gg / n, b / n]);
        }
        const ground = [0, 1, 2].map((c) => rows.slice(Math.round(H * 0.67)).reduce((s2, row) => s2 + row[c], 0) / (H - Math.round(H * 0.67)));
        const dist = (row) => Math.hypot(row[0] - ground[0], row[1] - ground[1], row[2] - ground[2]);
        for (let y = Math.round(H * 0.25); y < Math.round(H * 0.8); y++) {
          let ok = true;
          for (let k = y; k < y + 12; k++) if (dist(rows[k]) > 22) { ok = false; break; }
          if (ok) { horizon = y / H; break; }
        }
      }
      const sizes = job.kind === 'plate' ? [[2560, ''], [1280, '-1280']] : [[job.size, '']];
      for (const [long, suffix] of sizes) {
        const r = resized(c, long);
        out.push({ rel: `${job.kind === 'plate' ? 'plates' : 'fx'}/${job.src.replace(/^(plate|fx)-/, '')}${suffix}.webp`, url: webp(r), w: r.width, h: r.height, ...(horizon !== null ? { horizon: +horizon.toFixed(4) } : {}) });
      }
      return out;
    }

    // --- key: distance from magenta in a chroma sense. Pure magenta has
    // high R and B and low G; "magenta-ness" m = min(R, B) - G.
    const id = g.getImageData(0, 0, W, H);
    const p = id.data;
    const alpha = new Float32Array(W * H);
    for (let i = 0, j = 0; i < p.length; i += 4, j++) {
      const r = p[i], gg = p[i + 1], b = p[i + 2];
      const m = Math.min(r, b) - gg; // 255 for pure key, ~0 for neutrals
      // soft edge: fully opaque below 60, fully keyed above 150
      const a = m <= 60 ? 1 : m >= 150 ? 0 : 1 - (m - 60) / 90;
      alpha[j] = a;
    }
    // 1 px erode: an edge pixel takes the min alpha of its 4 neighbours
    const er = new Float32Array(alpha);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const j = y * W + x;
      if (alpha[j] > 0 && alpha[j] < 1 || alpha[j] === 1) {
        er[j] = Math.min(alpha[j], alpha[j - 1], alpha[j + 1], alpha[j - W], alpha[j + W]) * 0.5 + alpha[j] * 0.5;
      }
    }
    // decontaminate: remove the magenta that leaked into semi-transparent
    // edge pixels (un-mix the key colour by the pixel's alpha), and pull any
    // leftover magenta cast toward the pixel's own grey.
    for (let i = 0, j = 0; i < p.length; i += 4, j++) {
      const a = er[j];
      if (a <= 0.004) { p[i + 3] = 0; continue; }
      if (a < 1) {
        // Un-mix the key only where there is enough of the object to un-mix:
        // below a third, dividing by a tiny alpha blows the green channel up
        // into a green fringe, so those pixels go grey and fainter instead.
        if (a >= 0.35) {
          p[i] = Math.max(0, Math.min(255, (p[i] - 255 * (1 - a)) / a));
          p[i + 2] = Math.max(0, Math.min(255, (p[i + 2] - 255 * (1 - a)) / a));
          p[i + 1] = Math.max(0, Math.min(255, p[i + 1] / a));
        } else {
          const grey = p[i + 1];
          p[i] = grey; p[i + 2] = grey;
          er[j] = a * 0.5;
        }
      }
      const m = Math.min(p[i], p[i + 2]) - p[i + 1];
      if (m > 25) { const pull = (m - 25) * 0.8; p[i] -= pull; p[i + 2] -= pull; }
      p[i + 3] = Math.round(er[j] * 255);
    }
    g.putImageData(id, 0, 0);

    const cropTo = (x0, y0, x1, y1) => {
      const r = document.createElement('canvas');
      r.width = x1 - x0 + 1; r.height = y1 - y0 + 1;
      r.getContext('2d').drawImage(c, x0, y0, r.width, r.height, 0, 0, r.width, r.height);
      return r;
    };
    // bottom-centre of the opaque pixels within a box (the ground contact)
    const anchorOf = (x0, y0, x1, y1) => {
      for (let y = y1; y >= y0; y--) {
        let sx = 0, n = 0;
        for (let x = x0; x <= x1; x++) if (p[(y * W + x) * 4 + 3] > 200) { sx += x; n++; }
        if (n >= 3) return [Math.round(sx / n - x0), y - y0];
      }
      return [Math.round((x1 - x0) / 2), y1 - y0];
    };

    if (job.kind === 'layer') {
      // Layers keep their full canvas: their position on screen is the
      // painting's own composition (bottom-anchored, full width).
      out.push({ rel: `layers/${job.src}.webp`, url: webp(c, 0.9), w: W, h: H });
      return out;
    }

    // --- sheet: connected blobs on a coarse grid (4 px cells), so thin gaps
    // inside one object (a six-pack ring's holes) do not split it.
    const S = 4, gw = Math.ceil(W / S), gh = Math.ceil(H / S);
    const cell = new Uint8Array(gw * gh);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 40) cell[(y / S | 0) * gw + (x / S | 0)] = 1;
    const seen = new Uint8Array(gw * gh);
    const blobs = [];
    for (let k = 0; k < cell.length; k++) {
      if (!cell[k] || seen[k]) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0;
      const stack = [k];
      seen[k] = 1;
      while (stack.length) {
        const q = stack.pop();
        const cx = q % gw, cy = (q / gw) | 0;
        n++;
        x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const nk = ny * gw + nx;
          if (cell[nk] && !seen[nk]) { seen[nk] = 1; stack.push(nk); }
        }
      }
      if (n * S * S > 2500) blobs.push([x0 * S, y0 * S, Math.min(W - 1, x1 * S + S - 1), Math.min(H - 1, y1 * S + S - 1)]);
    }
    blobs.sort((a, b) => (Math.round(a[1] / 200) - Math.round(b[1] / 200)) || a[0] - b[0]);
    blobs.forEach(([x0, y0, x1, y1], i) => {
      const r = cropTo(x0, y0, x1, y1);
      const small = resized(r, 360);
      const k = small.width / r.width;
      const [ax, ay] = anchorOf(x0, y0, x1, y1);
      let opaque = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) opaque += p[(y * W + x) * 4 + 3] / 255;
      const fill = opaque / ((x1 - x0 + 1) * (y1 - y0 + 1));
      out.push({ rel: `${job.prefix}-${String(i + 1).padStart(2, '0')}.webp`, url: webp(small, 0.9), w: small.width, h: small.height, anchor: [Math.round(ax * k), Math.round(ay * k)], fill: +fill.toFixed(3) });
    });
    return out;
  }, { data, job });

  for (const o of res) {
    save(o.rel, o.url);
    manifest[o.rel] = { w: o.w, h: o.h, kind: job.kind, ...(o.anchor ? { anchor: o.anchor, fill: o.fill } : {}), ...(o.horizon !== undefined ? { horizon: o.horizon } : {}) };
  }
  // A sheet regenerated with fewer blobs must not leave stale sprites behind.
  if (job.kind === 'sheet') {
    for (const k of Object.keys(manifest)) if (k.startsWith(job.prefix) && !res.some((o) => o.rel === k)) { delete manifest[k]; fs.rmSync(path.join(OUT, k), { force: true }); }
  }
  console.log(job.src, '->', res.map((o) => `${o.rel} ${o.w}x${o.h}`).join(', '));
}
fs.writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));

if (CHECK) {
  fs.mkdirSync('art-src/check', { recursive: true });
  const files = Object.keys(manifest).filter((k) => manifest[k].kind !== 'plate');
  const cells = files.map((f) => `<figure><div class=w><img src="data:image/webp;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}"></div><div class=b><img src="data:image/webp;base64,${fs.readFileSync(path.join(OUT, f)).toString('base64')}"></div><figcaption>${f}</figcaption></figure>`).join('');
  const pg = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await pg.setContent(`<style>body{margin:0;padding:8px;font:11px monospace;display:grid;grid-template-columns:repeat(6,1fr);gap:8px;background:#888}figure{margin:0}div{height:110px;display:grid;place-items:center}.w{background:#fff}.b{background:#000}img{max-width:100%;max-height:104px}</style>${cells}`);
  await pg.screenshot({ path: 'art-src/check/cutouts.png', fullPage: true });
  console.log('check sheet: art-src/check/cutouts.png');
}
await browser.close();
