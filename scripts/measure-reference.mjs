// Measures the reference's motion from the recorded 100 ms frames, so the
// TEARDOWN's durations and easings are numbers, not impressions:
//  - activity: mean absolute pixel change between consecutive frames, which
//    shows where each transition starts and stops;
//  - track: the extent of a colour along one scanline per frame (the paper
//    circle's radius, a panel's edge), whose curve over time is the easing.
// Frames are decoded in a browser canvas; no image library.
//
//   node scripts/measure-reference.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'design-reference/makemepulse';
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<canvas id=c></canvas>');

async function analyse(files, mode, opts = {}) {
  const data = files.map((f) => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64'));
  return page.evaluate(async ({ data, mode, opts }) => {
    const c = document.getElementById('c');
    const g = c.getContext('2d', { willReadFrequently: true });
    const load = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = src; });
    const out = [];
    let prev = null;
    for (const src of data) {
      const img = await load(src);
      c.width = 240; c.height = Math.round((img.height / img.width) * 240);
      g.drawImage(img, 0, 0, c.width, c.height);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      if (mode === 'activity') {
        let d = 0;
        if (prev) for (let i = 0; i < px.length; i += 4) d += Math.abs(px[i] - prev[i]) + Math.abs(px[i + 1] - prev[i + 1]) + Math.abs(px[i + 2] - prev[i + 2]);
        out.push(prev ? d / (px.length / 4) / 3 : 0);
        prev = px;
      } else {
        // Width of the run of "paper" (light) pixels through the centre of a row.
        const y = Math.round(c.height * opts.row);
        const mid = Math.round(c.width / 2);
        const light = (x) => { const i = (y * c.width + x) * 4; return px[i] + px[i + 1] + px[i + 2] > opts.threshold; };
        let a = mid, b = mid;
        if (!light(mid)) { out.push(0); continue; }
        while (a > 0 && light(a - 1)) a--;
        while (b < c.width - 1 && light(b + 1)) b++;
        out.push((b - a + 1) / c.width);
      }
    }
    return out;
  }, { data, mode, opts });
}

function spans(series, step = 100, on = 0.6) {
  const res = [];
  let s = null;
  series.forEach((v, i) => {
    if (v > on && s === null) s = i;
    if (v <= on && s !== null) { res.push([s * step, i * step]); s = null; }
  });
  if (s !== null) res.push([s * step, series.length * step]);
  return res;
}

const report = {};
const segs = fs.readdirSync(path.join(ROOT, 'frames')).filter((d) => fs.existsSync(path.join(ROOT, 'frames', d, '100ms')));
for (const seg of segs) {
  const dir = path.join(ROOT, 'frames', seg, '100ms');
  const files = fs.readdirSync(dir).sort().map((f) => path.join(dir, f));
  const act = await analyse(files, 'activity');
  report[seg] = { frames: files.length, moving: spans(act), activity: act.map((v) => +v.toFixed(2)) };
  if (/circle|reveal|loader/.test(seg)) {
    report[seg].paperWidthMidRow = (await analyse(files, 'track', { row: 0.5, threshold: 600 })).map((v) => +v.toFixed(3));
  }
  console.log(seg, JSON.stringify(report[seg].moving));
}
fs.writeFileSync(path.join(ROOT, 'measurements.json'), JSON.stringify(report, null, 1));
await browser.close();
