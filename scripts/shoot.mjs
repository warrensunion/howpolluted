// Shoots every screen and state at 1440x900, 1920x1080 and 390x844 into
// design-reference/shots/<tag>/<size>/, and fails on what a person would hit:
// a console error, a page error, sideways scroll, or a state that never
// arrives. Every /api answer and Open-Meteo are stubbed with fixtures (below)
// so the shots are the same every run and can show failures on purpose -
// these numbers are test fixtures, not data (README.md in the folder says so).
//
// Starts its own Vite on 5190 (no watcher); real-GPU headless Chromium.
//   node scripts/shoot.mjs [tag] [sizes=1440x900,1920x1080,390x844] [only=<substring>]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { contactSheet } from './lib/sheet.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a, i) => (a.includes('=') ? a.split('=') : [i === 0 ? 'tag' : `_${i}`, a])));
const TAG = args.tag || new Date().toISOString().slice(0, 10);
const SIZES = (args.sizes || '1440x900,1920x1080,390x844').split(',');
const ONLY = args.only || '';
const PORT = 5190;
const BASE = `http://localhost:${PORT}`;
const OUT = path.join('design-reference/shots', TAG);

// ---- fixtures -------------------------------------------------------------
const WC = { name: 'ESA WorldCover 2021 v200', url: 'https://esa-worldcover.org/', license: 'CC BY 4.0' };
const TERRAIN = {
  land: { code: 50, label: 'Built-up', plate: 'land', agreement: 0.86, pixels: 441, source: WC },
  snow: { code: 70, label: 'Snow and ice', plate: 'snow', agreement: 1, pixels: 441, source: WC },
  water: { code: 80, label: 'Permanent water', plate: 'water', agreement: 0.97, pixels: 231, source: WC },
  outside: { code: null, label: 'Outside WorldCover', plate: 'snow', agreement: null, pixels: 0, note: 'WorldCover stops at 60°S, so there is no land-cover reading here (most of Antarctica is snow and ice).', source: WC },
  ocean: { code: 80, label: 'Open ocean', plate: 'water', agreement: null, pixels: 0, note: 'No WorldCover tile covers this point: it is outside WorldCover\'s land tiles, so open ocean.', source: WC },
};
const SOURCES = [
  { name: 'GHS-POP R2023A, epoch 2020, 30 arcsec (European Commission JRC)', url: 'https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php', license: 'CC BY 4.0' },
  { name: 'OpenStreetMap (Overpass API)', url: 'https://www.openstreetmap.org/copyright', license: 'ODbL 1.0' },
];
const LITTER = {
  kind: 'litter', tag: 'Estimate', value: 9.98, unit: '%', grade: 'Mildly poor', confidence: 'high', missing: [], failed: [], radiusM: 1000,
  sources: [...SOURCES, WC],
  inputs: [
    { key: 'base', label: 'Everywhere baseline', value: 0.2, unit: '%', effect: 0.2, display: '0.2 %' },
    { key: 'pop', label: 'Population density', value: 4477, unit: 'people/km²', effect: 7.38, display: '4,477 people/km²' },
    { key: 'roads', label: 'Road density', value: 22.2, unit: 'km/km²', effect: 1.84, display: '22.2 km/km²' },
    { key: 'coast', label: 'Distance to coast', value: null, unit: 'km', effect: 0, display: 'none within 2 km' },
    { key: 'terrain', label: 'Land cover', value: 50, unit: '', effect: 0.56, display: 'Built-up' },
  ],
};
const SOUND = {
  kind: 'sound', tag: 'Estimate', value: 63.4, unit: 'dB(A)', grade: 'Mildly poor', confidence: 'medium', missing: ['Nearest airport'], failed: [], radiusM: 1500,
  sources: SOURCES,
  inputs: [
    { key: 'base', label: 'Quiet baseline', value: 35, unit: 'dB', effect: 35, display: '35 dB' },
    { key: 'major', label: 'Major roads', value: 4.1, unit: 'km/km²', effect: 21.2, display: '4.1 km/km²' },
    { key: 'minor', label: 'Other roads', value: 15.9, unit: 'km/km²', effect: 4.3, display: '15.9 km/km²' },
    { key: 'rail', label: 'Railways', value: 0.6, unit: 'km/km²', effect: 2.1, display: '0.6 km/km²' },
    { key: 'pop', label: 'Population density', value: 4477, unit: 'people/km²', effect: 0.8, display: '4,477 people/km²' },
  ],
};
const LIGHT_OK = { kind: 'light', tag: 'Modelled', value: 8.4, unit: '× natural sky', mcd: 1.46, grade: 'Poor', sources: [{ name: 'The New World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016)', url: 'https://doi.org/10.5880/GFZ.1.4.2016.001', license: 'CC BY-NC 4.0' }] };
const LIGHT_NA = { error: 'not-available', source: 'The New World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016)', message: 'The sky-brightness atlas has not been added to HowPolluted yet.' };
function airHours(pm) {
  const now = Date.now();
  const time = Array.from({ length: 36 }, (_, i) => new Date(now - (30 - i) * 3600e3).toISOString().slice(0, 13) + ':00');
  return { hourly: { time, pm2_5: time.map((_, i) => pm + Math.sin(i) * 3), pm10: time.map(() => pm * 1.6), nitrogen_dioxide: time.map(() => 21), ozone: time.map(() => 38) } };
}

// Each state: a URL, the stubs it runs with, what to wait for, and an action.
const P = { toronto: '43.6532,-79.3832', alps: '46.5000,8.0300', lake: '43.5000,-78.0000', pacific: '0.0000,-150.0000' };
const STATES = [
  { name: '01-loader', url: '/', wait: 900, stub: {} },
  { name: '02-loader-disc', url: '/', waitFor: '.hp-loader__disc.is-in', wait: 900 },
  { name: '03-globe', url: '/', act: async (p) => { await p.click('.hp-loader__disc'); }, waitFor: '.gl.is-in', wait: 2600 },
  { name: '04-globe-bad-input', url: '/?intro=0', waitFor: '.gl.is-in', act: async (p) => { await p.fill('#gl-at', 'abc'); await p.click('.gl-form [type=submit]'); }, wait: 2400 },
  { name: '05-globe-flat-nowebgl', url: '/?intro=0&gl=0', waitFor: '.gl-flat', wait: 2400 },
  { name: '06-detect-loading', url: `/?intro=0#/at/${P.toronto}`, stub: { terrainDelay: 60000 }, wait: 1200 },
  { name: '07-detect-built-up', url: `/?intro=0#/at/${P.toronto}`, waitFor: '.dt.has-world .dt-pick:not([hidden])', wait: 1600 },
  { name: '08-detect-snow', url: `/?intro=0#/at/${P.alps}`, stub: { terrain: 'snow' }, waitFor: '.dt.has-world', wait: 1600 },
  { name: '09-detect-water', url: `/?intro=0#/at/${P.lake}`, stub: { terrain: 'water' }, waitFor: '.dt.has-world', wait: 1600 },
  { name: '10-detect-open-ocean', url: `/?intro=0#/at/${P.pacific}`, stub: { terrain: 'ocean' }, waitFor: '.dt.has-world', wait: 1600 },
  { name: '11-detect-failed', url: `/?intro=0#/at/${P.toronto}`, stub: { terrainFail: true }, waitFor: '.dt.is-failed', wait: 600 },
  { name: '12-litter-mid', url: `/?intro=0#/at/${P.toronto}/litter`, waitFor: '.lt.is-playing', wait: 2600 },
  { name: '13-litter-card', url: `/?intro=0#/at/${P.toronto}/litter`, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '14-litter-snow-card', url: `/?intro=0#/at/${P.alps}/litter`, stub: { terrain: 'snow', litter: { value: 0.6, grade: 'Good' } }, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '15-water-mid', url: `/?intro=0#/at/${P.toronto}/water`, waitFor: '.lt.is-playing', wait: 3200 },
  { name: '16-water-card', url: `/?intro=0#/at/${P.toronto}/water`, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '17-air-mid', url: `/?intro=0#/at/${P.toronto}/air`, stub: { pm: 48 }, waitFor: '.ar-tally:not([hidden])', wait: 2000 },
  { name: '18-air-card', url: `/?intro=0#/at/${P.toronto}/air`, stub: { pm: 48 }, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '19-air-nowebgl', url: `/?intro=0&gl=0#/at/${P.toronto}/air`, stub: { pm: 48 }, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '20-air-source-failed', url: `/?intro=0#/at/${P.toronto}/air`, stub: { airFail: true }, waitFor: '.sc-card.is-in', wait: 1000 },
  { name: '21-light-mid', url: `/?intro=0#/at/${P.toronto}/light`, stub: { light: 'ok' }, waitFor: '.li-tally:not([hidden])', wait: 2600 },
  { name: '22-light-card', url: `/?intro=0#/at/${P.toronto}/light`, stub: { light: 'ok' }, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '23-light-not-available', url: `/?intro=0#/at/${P.toronto}/light`, waitFor: '.sc-card.is-in', wait: 1000 },
  { name: '24-sound-mid', url: `/?intro=0#/at/${P.toronto}/sound`, waitFor: '.so-tally:not([hidden])', wait: 2600 },
  { name: '25-sound-card', url: `/?intro=0#/at/${P.toronto}/sound`, waitFor: '.sc-card.is-in', wait: 1200 },
  { name: '26-sound-estimate-failed', url: `/?intro=0#/at/${P.toronto}/sound`, stub: { soundFail: true }, waitFor: '.sc-card.is-in', wait: 1000 },
  { name: '27-explain', url: `/?intro=0#/at/${P.toronto}/litter`, stub: { explain: true }, waitFor: '.sc-card.is-in', act: async (p) => { await p.click('[data-act=explain]'); await p.waitForSelector('.sc-card-ai:not(:empty)'); }, wait: 800 },
  { name: '28-reduced-motion-litter', url: `/?intro=0&motion=reduce#/at/${P.toronto}/litter`, waitFor: '.sc-card.is-in', wait: 800 },
  { name: '30-detect-antarctica', url: '/?intro=0#/at/-75.0000,0.0000', stub: { terrain: 'outside' }, waitFor: '.dt.has-world', wait: 1600 },
  { name: '31-replay-ends-on-card', url: `/?intro=0#/at/${P.toronto}/air`, stub: { pm: 30 }, waitFor: '.sc-card.is-in', act: async (p) => { await p.click('[data-act=replay]'); await p.waitForTimeout(1500); await p.waitForSelector('.sc-card.is-in', { timeout: 30000 }); }, wait: 800 },
  { name: '32-litter-with-failed-source', url: `/?intro=0#/at/${P.toronto}/litter`, stub: { litter: { failed: [{ source: 'OpenStreetMap (Overpass API)', message: 'OpenStreetMap (Overpass) is busy' }], missing: ['Road density', 'Distance to coast'], confidence: 'low', sources: [SOURCES[0], WC], inputs: [LITTER.inputs[0], LITTER.inputs[1], LITTER.inputs[4]], value: 3.4, grade: 'Moderate' } }, waitFor: '.sc-card.is-in', wait: 800 },
  { name: '29-reduced-motion-globe', url: '/?intro=0&motion=reduce', waitFor: '.gl.is-in', wait: 1500 },
];

const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function stubs(page, s = {}) {
  await page.route('**/api/terrain**', async (route) => {
    if (s.terrainDelay) await new Promise((r) => setTimeout(r, s.terrainDelay));
    if (s.terrainFail) return route.fulfill(json({ error: 'source', source: 'ESA WorldCover 2021 v200', message: 'WorldCover timed out' }, 502));
    route.fulfill(json(TERRAIN[s.terrain || 'land']));
  });
  await page.route('**/api/estimate**', (route) => {
    const kind = new URL(route.request().url()).searchParams.get('kind');
    if (kind === 'sound') {
      if (s.soundFail) return route.fulfill(json({ error: 'source', kind: 'sound', message: 'Too few of the estimate\'s inputs could be read here to give a number.', failed: [{ source: 'OpenStreetMap (Overpass API)', message: 'OpenStreetMap (Overpass) is busy' }] }, 503));
      return route.fulfill(json(SOUND));
    }
    route.fulfill(json({ ...LITTER, ...(s.litter || {}) }));
  });
  await page.route('**/api/light**', (route) => route.fulfill(s.light === 'ok' ? json(LIGHT_OK) : json(LIGHT_NA, 503)));
  await page.route('**/api/explain', (route) => {
    if (route.request().method() === 'GET') return route.fulfill(json({ enabled: !!s.explain }));
    route.fulfill(json({ model: 'fixture', text: 'This is an estimate built from the inputs above, not a measurement. Population density did most of the work: about 4,500 people per square kilometre round this point, plus a dense road network.' }));
  });
  await page.route('**/air-quality-api.open-meteo.com/**', (route) => (s.airFail ? route.fulfill(json({ error: true }, 500)) : route.fulfill(json(airHours(s.pm ?? 12)))));
}

// ---- run ------------------------------------------------------------------
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], { env: { ...process.env, CHOKIDAR_USEPOLLING: '0' }, stdio: 'pipe' });
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('vite did not start')), 30000);
  vite.stdout.on('data', (d) => { if (String(d).includes('Local')) { clearTimeout(t); resolve(); } });
});
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const problems = [];
// Warm-up: Vite pre-bundles three.js on the first visit; do it once, unshot.
{
  const w = await browser.newPage();
  await w.goto(`${BASE}/?intro=0#/at/0,0/air`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await w.waitForTimeout(8000);
  await w.close();
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'README.md'), `# Shots ${TAG}\n\nMade by \`node scripts/shoot.mjs\`. Every API answer in these shots is a **test fixture** (see the script), chosen to show each state - including failures - the same way every run. They are not data about these places.\n`);

for (const size of SIZES) {
  const [width, height] = size.split('x').map(Number);
  const dir = path.join(OUT, size);
  fs.mkdirSync(dir, { recursive: true });
  for (const st of STATES.filter((s) => s.name.includes(ONLY))) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      if (/Failed to load resource: the server responded with a status of (50[23]|500)/.test(m.text())) return; // the stubbed failures themselves
      errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await stubs(page, st.stub);
    try {
      await page.goto(BASE + st.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      if (st.act && !st.waitFor?.startsWith('.sc-card')) {
        if (st.name === '03-globe') await page.waitForSelector('.hp-loader__disc.is-in', { timeout: 30000 });
        if (st.name !== '03-globe' && st.waitFor) await page.waitForSelector(st.waitFor, { timeout: 30000 });
        await st.act(page);
      }
      if (st.waitFor) await page.waitForSelector(st.waitFor, { timeout: 40000 });
      if (st.act && st.waitFor?.startsWith('.sc-card')) await st.act(page);
      await page.waitForTimeout(st.wait || 500);
      await page.screenshot({ path: path.join(dir, `${st.name}.png`) });
      // The page never scrolls (fixed app), so check what a person would
      // miss instead: a panel or control cut off by the viewport's sides.
      const cut = await page.evaluate(() => document.querySelector('.hp-loader') ? [] : [...document.querySelectorAll('.sc-card, .dt-card, .gl-panel, .hp-btn, .sc-back, .dt-back, .lt-tally, .ar-tally, .li-tally, .so-tally, .so-toggle')]
        .filter((e) => e.offsetParent || getComputedStyle(e).position === 'fixed')
        .map((e) => [e.className.split(' ')[0], e.getBoundingClientRect()])
        .filter(([, r]) => r.width && (r.left < -1 || r.right > innerWidth + 1))
        .map(([c, r]) => `${c} ${Math.round(r.left)}..${Math.round(r.right)}`));
      for (const c of cut) problems.push(`${size} ${st.name}: cut off at the side: ${c}`);
    } catch (err) {
      problems.push(`${size} ${st.name}: ${err.message.split('\n')[0]}`);
      await page.screenshot({ path: path.join(dir, `${st.name}-FAILED.png`) }).catch(() => {});
    }
    for (const e of errors) problems.push(`${size} ${st.name}: console: ${e}`);
    console.log(size, st.name, errors.length ? `(${errors.length} errors)` : 'ok');
    await ctx.close();
  }
}
for (const size of SIZES) {
  const dir = path.join(OUT, size);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const phone = size.startsWith('390');
  await contactSheet(browser, files.map((f) => ({ file: path.join(dir, f), label: f.replace('.png', '') })), path.join(OUT, `sheet-${size}.png`), { cols: phone ? 8 : 5, width: phone ? 190 : 300 });
}
await browser.close();
vite.kill();
fs.writeFileSync(path.join(OUT, 'problems.txt'), problems.join('\n') || 'none');
console.log(problems.length ? `\n${problems.length} problems:\n${problems.join('\n')}` : '\nno problems');
process.exit(problems.length ? 1 : 0);
