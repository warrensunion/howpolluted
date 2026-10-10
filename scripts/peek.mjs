// Quick look at one URL while building: real-GPU headless Chromium, an
// optional click script, a screenshot and the console. scripts/shoot.mjs is
// the full, repeatable version.
//   node scripts/peek.mjs <url> <out.png> [WxH] [waitMs] [js-to-run-before-shot]
import { chromium } from 'playwright';

const [url, out, size = '1440x900', wait = '3000', js] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const b = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('console', (m) => console.log(`[${m.type()}]`, m.text()));
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto(url);
await p.waitForTimeout(Number(wait));
if (js) {
  await p.evaluate(`(async () => { ${js} })()`);
  await p.waitForTimeout(1500);
}
await p.screenshot({ path: out });
await b.close();
