// Records the craft reference (2019.makemepulse.com) section by section so
// the TEARDOWN's timings are measured, not remembered: every painted frame via
// CDP screencast, resampled to an even 100 ms strip per segment, a contact
// sheet and a GIF (ffmpeg) per segment. Runs headless on the real GPU (ANGLE
// D3D11) - SwiftShader would stretch every timing.
//
// The walkthrough follows the site's own logic (read from its bundle): the
// loader line draws, a paper circle pops with the title; hovering it grows it
// and turns the cursor into "Enter"; clicking it slides the frame in; START
// shows 10 s later; NEXT steps through the scenes.
//
//   node scripts/record-reference.mjs [segment...]
// Raw and 100 ms frames go to design-reference/makemepulse/frames/ (ignored by
// git, ~100 MB); sheets/ and gifs/ are kept.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startRecording, resample } from './lib/recorder.mjs';
import { contactSheet } from './lib/sheet.mjs';

const ROOT = 'design-reference/makemepulse';
const W = 1440, H = 900;

const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
const log = [];

async function segment(name, ms, action) {
  const raw = path.join(ROOT, 'frames', name, 'raw');
  fs.rmSync(path.join(ROOT, 'frames', name), { recursive: true, force: true });
  const rec = await startRecording(page, raw, { quality: 75, maxWidth: 960 });
  const t = Date.now();
  if (action) await action();
  await page.waitForTimeout(Math.max(0, ms - (Date.now() - t)));
  const frames = await rec.stop();
  const strip = resample(frames, 100);
  const dir100 = path.join(ROOT, 'frames', name, '100ms');
  fs.mkdirSync(dir100, { recursive: true });
  strip.forEach((f, i) => fs.copyFileSync(f.file, path.join(dir100, `${String(i).padStart(4, '0')}.jpg`)));
  // Sheets at 200 ms read better than 100 ms at thumbnail size; the 100 ms
  // strip is on disk for measuring.
  const every = resample(frames, 200);
  await contactSheet(browser, every.map((f) => ({ file: f.file, label: `${name} ${f.t}ms` })),
    path.join(ROOT, 'sheets', `${name}.png`), { cols: 8, width: 220 });
  fs.mkdirSync(path.join(ROOT, 'gifs'), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '10', '-i', path.join(dir100, '%04d.jpg'),
    '-vf', 'scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer',
    path.join(ROOT, 'gifs', `${name}.gif`)]);
  log.push({ name, ms, frames: frames.length, fps: +(frames.length / (ms / 1000)).toFixed(1) });
  console.log(name, frames.length, 'frames');
}

const shot = (name) => page.screenshot({ path: path.join(ROOT, 'stills', `${name}.png`) });
fs.mkdirSync(path.join(ROOT, 'stills'), { recursive: true });

await segment('01-loader', 24000, () => page.goto('https://2019.makemepulse.com/', { waitUntil: 'domcontentloaded' }));
await shot('01-landing-circle');
await segment('02-circle-hover', 3000, async () => {
  for (let i = 0; i <= 10; i++) { await page.mouse.move(200 + i * 52, 450); await page.waitForTimeout(40); }
});
await shot('02-circle-hover');
await segment('03-enter-reveal', 16000, () => page.mouse.click(W / 2, H / 2));
await shot('03-landing-frame');
await segment('04-start-hover', 2000, () => page.locator('.landing__button').hover({ force: true }).catch(() => {}));
await shot('04-start-hover');
await segment('05-start-to-scene1', 25000, () => page.locator('.landing__button').click({ force: true }));
await shot('05-scene1');
await segment('06-scene1-cursor', 8000, async () => {
  for (let i = 0; i <= 40; i++) { await page.mouse.move(300 + i * 20, 300 + Math.sin(i / 4) * 150); await page.waitForTimeout(60); }
  await page.mouse.down(); for (let i = 0; i < 20; i++) { await page.mouse.move(1100 - i * 30, 500); await page.waitForTimeout(40); } await page.mouse.up();
});
// Each chapter only offers NEXT once its gesture has been done (scene 1:
// drag on the ground to grow flowers; later ones: click, hold, drag). Try
// all three in turn until NEXT shows, recording the whole interaction.
const nextShown = () => page.evaluate(() => !document.querySelector('.next-btn')?.classList.contains('is-hidden'));
async function playChapter() {
  const t0 = Date.now();
  let i = 0;
  while (!(await nextShown()) && Date.now() - t0 < 60000) {
    const y = 520 + (i % 3) * 90;
    await page.mouse.move(250, y);
    await page.mouse.down();
    for (let k = 0; k <= 24; k++) { await page.mouse.move(250 + k * 40, y - Math.sin(k / 3) * 40); await page.waitForTimeout(30); }
    await page.mouse.up();
    await page.mouse.click(W / 2 + ((i * 97) % 400) - 200, H / 2 + ((i * 53) % 200) - 100);
    await page.mouse.move(W / 2, H / 2);
    await page.mouse.down(); await page.waitForTimeout(2500); await page.mouse.up();
    i++;
  }
  return Date.now() - t0;
}
for (let s = 1; s <= 4; s++) {
  let took = 0;
  await segment(`${String(6 + s * 2).padStart(2, '0')}-chapter${s}-play`, 1000, async () => { took = await playChapter(); });
  console.log(`chapter ${s}: NEXT after ${took} ms`, await nextShown());
  await shot(`chapter${s}-done`);
  await segment(`${String(7 + s * 2).padStart(2, '0')}-chapter${s}-next`, 14000, () => page.locator('.next-btn').click({ force: true }).catch((e) => console.log('next', e.message)));
  await shot(`chapter${s + 1}-start`);
}
fs.writeFileSync(path.join(ROOT, 'record-log.json'), JSON.stringify(log, null, 1));
await browser.close();
