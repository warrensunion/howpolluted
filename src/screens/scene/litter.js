// Land litter and Water. The painted plate (land / snow / water) with its
// foreground layer in front and, between them on one 2D canvas, litter that
// falls and piles up until it covers the share of the ground the estimate
// gives (litter-sim.js plans the pile; a tally climbs to the card's number as
// pieces land). On water the pieces float and bob, and an oil and chemical
// slick spreads under them, drawn the same size as the estimate (the card
// says no dataset measures spills here). Click or Space skips to the end;
// reduced motion draws the end state at once. No WebGL, so nothing to fall
// back from.
import { planPile } from './litter-sim.js';
import { parallax } from '../../ui/parallax.js';
import './litter.css';

const FALL_SPREAD = 4.6; // s over which pieces start falling
const FALL_TIME = 0.85; // s from the sky to the ground
const SETTLE = 0.35; // s of bounce

let manifestP = null;
const manifest = () => (manifestP ||= fetch('/art/manifest.json').then((r) => r.json()));
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

export function mount(host, result, { still, hint, failed }) {
  const plateName = result.plate;
  const water = result.kind === 'water';
  const big = innerWidth > 1300;
  const wrap = document.createElement('div');
  wrap.className = 'lt';
  wrap.innerHTML = `
    <div class="lt-back">
      <img class="lt-plate" alt="" width="1536" height="1024" src="/art/plates/${plateName}${big ? '' : '-1280'}.webp">
      <canvas class="lt-canvas" aria-hidden="true"></canvas>
    </div>
    <img class="lt-fg" alt="" width="1536" height="1024" src="/art/layers/fg-${plateName}.webp">
    <p class="lt-tally" hidden><span class="lt-tally-n">0.0</span>% ${water ? 'of the surface' : 'of the ground'} <span class="hp-tag hp-tag--estimate">Estimate</span></p>`;
  host.appendChild(wrap);
  const back = wrap.querySelector('.lt-back');
  const plate = wrap.querySelector('.lt-plate');
  const fg = wrap.querySelector('.lt-fg');
  const canvas = wrap.querySelector('.lt-canvas');
  const tally = wrap.querySelector('.lt-tally');
  const tallyN = wrap.querySelector('.lt-tally-n');
  const g = canvas.getContext('2d');
  const px = still ? null : parallax(wrap, [[back, 10], [fg, 26]]);
  if (failed) wrap.classList.add('is-failed');
  const SPILL_NOTE = 'The spill in the picture covers the same share as the estimate; no dataset measures spills at this point.';
  if (water && !(result.notes || []).includes(SPILL_NOTE)) result.notes = [...(result.notes || []), SPILL_NOTE];

  let raf = 0;
  let t0 = 0;
  let items = [];
  let sprites = [];
  let slick = null;
  let geom = null;
  let skip = false;
  let doneResolve = null;
  let destroyed = false;

  // Where the plate lands on screen (object-fit: cover, positioned centre
  // 60%), so the ground band starts at the plate's measured horizon.
  function layout(m) {
    const meta = m[`plates/${plateName}.webp`];
    const w = back.clientWidth, h = back.clientHeight;
    const k = Math.max(w / meta.w, h / meta.h);
    const ph = meta.h * k;
    const top = (h - ph) * 0.6;
    const dpr = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const horizon = top + meta.horizon * ph;
    // The pile stays where it can be seen: below the horizon, above the
    // foreground foliage's lowest line (~78% of the height), and left of the
    // card's column on wide screens - so the drawn share matches the number.
    const cardW = w > 900 ? Math.min(470, w * 0.36) : 0;
    return { w, h, ground: { x0: 0, w: w - cardW, top: horizon + h * 0.03, bottom: h * 0.8 } };
  }

  function drawSlick(p) {
    if (!slick) return;
    const { cx, cy, rx, ry, oil, chem, seed } = slick;
    const k = Math.min(1, p);
    g.save();
    g.beginPath();
    // A blobby ellipse: the radius wobbles with three seeded sines.
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.05) {
      const wob = 1 + 0.13 * Math.sin(a * 3 + seed) + 0.08 * Math.sin(a * 5 + seed * 2) + 0.05 * Math.sin(a * 9 + seed * 3);
      const x = cx + Math.cos(a) * rx * k * wob;
      const y = cy + Math.sin(a) * ry * k * wob;
      a === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.closePath();
    g.clip();
    g.globalAlpha = 0.85;
    g.fillStyle = oil;
    g.save();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    g.translate(-cx + (p * 12) % 512, -cy);
    g.fillRect(cx - rx * 2, cy - rx * 4, rx * 4 + 1024, rx * 8);
    g.restore();
    g.globalAlpha = 0.45;
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = chem;
    g.fillRect(cx - rx * 1.2, cy - ry * 1.2, rx * 2.4, ry * 2.4);
    g.restore();
    g.save();
    g.globalAlpha = 0.7;
    g.strokeStyle = '#2b2d3a';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.05) {
      const wob = 1 + 0.13 * Math.sin(a * 3 + seed) + 0.08 * Math.sin(a * 5 + seed * 2) + 0.05 * Math.sin(a * 9 + seed * 3);
      const x = cx + Math.cos(a) * rx * k * wob;
      const y = cy + Math.sin(a) * ry * k * wob;
      a === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
  }

  function frame(now) {
    if (destroyed) return;
    const t = skip || still ? 1e9 : (now - t0) / 1000;
    const { w, h } = geom;
    g.clearRect(0, 0, w, h);
    drawSlick(water ? Math.min(1, Math.max(0, (t - 0.6) / 5)) : 0);
    let landed = 0;
    let coverNow = 0;
    for (const it of items) {
      const start = 0.4 + it.t * FALL_SPREAD;
      const s = (t - start) / FALL_TIME;
      if (s <= 0) continue;
      const img = it.sprite.img;
      const dw = it.sprite.w * it.scale;
      const dh = it.sprite.h * it.scale;
      let y = it.y;
      let rot = it.rot;
      if (s < 1) {
        // gravity: y from above the screen, accelerating
        y = -dh - 40 + (it.y + dh + 40) * s * s;
        rot = it.rot + (1 - s) * (it.flip ? 2.2 : -2.2);
      } else {
        landed++;
        coverNow += it.cover;
        const b = (t - start - FALL_TIME) / SETTLE;
        if (b < 1) y -= Math.sin(b * Math.PI) * dh * 0.18 * (1 - b);
        if (water) y += Math.sin(t * 1.6 + it.x * 0.05) * 2.2;
      }
      g.save();
      g.translate(it.x, y);
      if (s >= 1) {
        // contact shadow, or a ripple ring on water
        g.save();
        g.scale(1, 0.28);
        g.beginPath();
        g.ellipse(0, 0, dw * 0.46, dw * 0.46, 0, 0, Math.PI * 2);
        if (water) { g.strokeStyle = 'rgba(241,237,229,0.55)'; g.lineWidth = 2.5; g.stroke(); }
        else { g.fillStyle = 'rgba(43,45,58,0.16)'; g.fill(); }
        g.restore();
      }
      g.rotate(rot);
      if (it.flip) g.scale(-1, 1);
      const ax = it.sprite.anchor[0] * it.scale;
      const ay = it.sprite.anchor[1] * it.scale;
      g.drawImage(img, -ax, -ay, dw, dh);
      g.restore();
    }
    tallyN.textContent = Math.min(result.value, coverNow).toFixed(result.value < 10 ? 1 : 0);
    if (landed === items.length && t > 0.6 + (water ? 5 : 0)) {
      tallyN.textContent = result.value.toFixed(result.value < 10 ? 1 : 0);
      doneResolve?.();
      doneResolve = null;
      if (!water) return; // land holds still; water keeps bobbing
    }
    raf = requestAnimationFrame(frame);
  }

  const onSkip = (e) => {
    if (e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter') return;
    skip = true;
  };

  async function prepare() {
    const m = await manifest();
    geom = layout(m);
    const keys = Object.keys(m).filter((k) => k.startsWith('trash/'));
    const imgs = await Promise.all(keys.map((k) => loadImg(`/art/${k}`).catch(() => null)));
    sprites = keys.map((k, i) => ({ ...m[k], img: imgs[i] })).filter((s) => s.img);
    if (water) {
      const [oil, chem] = await Promise.all([loadImg('/art/fx/oil.webp'), loadImg('/art/fx/chemical.webp')]);
      const span = geom.ground.bottom - geom.ground.top;
      // Spill area = exactly the estimate's share of the water band.
      const area = Math.min(1, result.value / 100) * geom.w * span;
      const ry = Math.sqrt(area / (Math.PI * (geom.w / span) * 0.9)) ;
      slick = {
        cx: geom.w * 0.55, cy: geom.ground.top + span * 0.45,
        rx: ry * (geom.w / span) * 0.9, ry,
        oil: g.createPattern(oil, 'repeat'), chem: g.createPattern(chem, 'repeat'), seed: 1.7,
      };
    }
    const groundArea = geom.ground.w * (geom.ground.bottom - geom.ground.top);
    items = planPile(result.value, geom.ground, sprites, Math.round(Math.abs(result.place?.lat * 1000 + result.place?.lon * 7)) || 1);
    for (const it of items) it.cover = (it.sprite.w * it.sprite.h * it.sprite.fill * it.scale * it.scale / groundArea) * 100;
  }

  const ready = Promise.all([plate.decode().catch(() => {}), failed ? null : prepare()]);

  return {
    play() {
      return ready.then(() => new Promise((resolve) => {
        if (destroyed) return resolve();
        doneResolve = resolve;
        tally.hidden = false;
        wrap.classList.add('is-playing');
        if (!still) { hint?.show('Click to skip'); setTimeout(() => hint?.hide(), 2600); }
        addEventListener('pointerdown', onSkip);
        addEventListener('keydown', onSkip);
        t0 = performance.now();
        raf = requestAnimationFrame(frame);
      }));
    },
    rest() { cancelAnimationFrame(raf); px?.destroy(); },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      removeEventListener('pointerdown', onSkip);
      removeEventListener('keydown', onSkip);
      px?.destroy();
      wrap.remove();
    },
  };
}
