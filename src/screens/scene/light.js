// Light. The night-city plate under a sky that starts pristine - every star
// to magnitude 6.6 and the Milky Way - then the place's artificial glow rises
// from the horizon, the sky lifts toward the atlas's brightness, and each
// star fainter than the naked-eye limit for that sky (core/sky-math.js) fades
// out, faintest first; the Milky Way goes once the ratio passes Falchi's
// "winter Milky Way lost" level (1.28). 2D canvas; reduced motion draws the
// end. With no atlas number the plate stands still and no stars are drawn,
// since any sky would be a claim. ?ratio= forces a level (dev).
import { limitingMagnitude } from '../../core/sky-math.js';
import { devFlag } from '../../core/env.js';
import { parallax } from '../../ui/parallax.js';
import './light.css';

const FADE = 5; // s
const STARS = 1400; // to mag 6.6 in this slice of sky; ~330 survive a 5th-magnitude city sky

export function mount(host, result, { still, hint, failed }) {
  const forced = Number(devFlag('ratio'));
  const ratio = forced > 0 ? forced : result.value ?? 0;
  const big = innerWidth > 1300;
  const wrap = document.createElement('div');
  wrap.className = 'li';
  wrap.innerHTML = `
    <div class="li-back">
      <canvas class="li-sky" aria-hidden="true"></canvas>
      <img class="li-plate" alt="" width="1536" height="1024" src="/art/plates/night-city${big ? '' : '-1280'}.webp">
    </div>
    <p class="li-tally" hidden>Stars to magnitude <span class="li-tally-n">6.6</span> <span class="hp-tag hp-tag--modelled">Modelled</span></p>`;
  host.appendChild(wrap);
  const back = wrap.querySelector('.li-back');
  const canvas = wrap.querySelector('.li-sky');
  const tally = wrap.querySelector('.li-tally');
  const tallyN = wrap.querySelector('.li-tally-n');
  const g = canvas.getContext('2d');
  const px = still ? null : parallax(wrap, [[back, 8]]);
  if (failed || forced <= 0 && result.value === undefined) wrap.classList.add('is-failed');

  // Stars: seeded positions; magnitudes from a power law (each magnitude
  // fainter holds ~2.5x as many stars, the naked-eye count's slope).
  let s = 97;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const stars = Array.from({ length: STARS }, () => {
    const u = rnd();
    // inverse of N(<m) ∝ 2.5^m on [-1, 6.6]: most stars are faint
    const mag = Math.log(1 + u * (Math.pow(2.5, 7.6) - 1)) / Math.log(2.5) - 1;
    return { x: rnd(), y: Math.pow(rnd(), 1.25) * 0.78, mag, tw: rnd() * 6.28 };
  });
  const endLimit = limitingMagnitude(ratio);
  // The Milky Way as ink stipple: tiny dots, densest along the band's spine.
  const mw = Array.from({ length: 5200 }, () => {
    const a = rnd();
    const spread = (rnd() + rnd() + rnd() - 1.5) / 1.5;
    return { x: a, y: 0.06 + a * 0.5 + spread * 0.09 * (1.2 - Math.abs(a - 0.5)), r: rnd() };
  });

  let raf = 0;
  let destroyed = false;

  function draw(k, t) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = ratio * k;
    const limit = limitingMagnitude(r);
    // Sky: the plate's night, lifted toward a sodium-tinted glow from below.
    const glow = Math.min(1, Math.log10(1 + r) / 1.6);
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, mix('#1d2340', '#4a4a62', glow));
    grad.addColorStop(0.6, mix('#283050', '#7a6a72', glow));
    grad.addColorStop(1, mix('#4a5070', '#c8946a', glow));
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    // The light dome over the city: a sodium glow rising off the skyline.
    if (glow > 0.02) {
      const dome = g.createRadialGradient(w * 0.5, h * 0.78, 0, w * 0.5, h * 0.78, Math.max(w, h) * 0.7);
      dome.addColorStop(0, `rgba(226,170,110,${(glow * 0.55).toFixed(3)})`);
      dome.addColorStop(1, 'rgba(226,170,110,0)');
      g.fillStyle = dome;
      g.fillRect(0, 0, w, h);
    }
    // Milky Way: gone above Falchi's 1.28 (winter Milky Way lost).
    const mwA = Math.max(0, 1 - r / 1.28) * 0.5;
    if (mwA > 0.01) {
      for (const p of mw) {
        g.fillStyle = `rgba(241,237,229,${(mwA * (0.35 + p.r * 0.5)).toFixed(3)})`;
        g.fillRect(p.x * w, p.y * h, 0.8 + p.r * 0.9, 0.8 + p.r * 0.9);
      }
    }
    for (const st of stars) {
      const vis = Math.max(0, Math.min(1, (limit - st.mag) / 0.35));
      if (vis <= 0) continue;
      const size = Math.max(0.9, (6.8 - st.mag) * 0.5);
      const tw = still ? 1 : 0.8 + 0.2 * Math.sin(t * 2 + st.tw);
      const bright = 0.55 + 0.45 * Math.min(1, (6.6 - st.mag) / 5);
      g.fillStyle = `rgba(250,246,236,${(vis * tw * bright).toFixed(3)})`;
      g.beginPath();
      g.arc(st.x * w, st.y * h, size, 0, Math.PI * 2);
      g.fill();
      if (st.mag < 1.5) {
        g.strokeStyle = `rgba(250,246,236,${(vis * 0.6).toFixed(3)})`;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(st.x * w - size * 3, st.y * h); g.lineTo(st.x * w + size * 3, st.y * h);
        g.moveTo(st.x * w, st.y * h - size * 3); g.lineTo(st.x * w, st.y * h + size * 3);
        g.stroke();
      }
    }
    tallyN.textContent = limit.toFixed(1);
  }

  const ready = wrap.querySelector('.li-plate').decode().catch(() => {});

  return {
    play() {
      return ready.then(() => new Promise((resolve) => {
        if (destroyed) return resolve();
        if (wrap.classList.contains('is-failed')) return resolve();
        tally.hidden = false;
        if (still) { draw(1, 0); return resolve(); }
        const t0 = performance.now();
        let resolved = false;
        const tick = (now) => {
          if (destroyed) return;
          const t = (now - t0) / 1000;
          const k = Math.min(1, Math.max(0, (t - 1) / FADE));
          draw(1 - Math.pow(1 - k, 2), t);
          if (k >= 1 && !resolved) { resolved = true; resolve(); }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        hint?.show('Watch the sky');
        setTimeout(() => hint?.hide(), 2400);
      }));
    },
    rest() { cancelAnimationFrame(raf); px?.destroy(); },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      px?.destroy();
      wrap.remove();
    },
  };
}

function mix(a, b, k) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(',')})`;
}
