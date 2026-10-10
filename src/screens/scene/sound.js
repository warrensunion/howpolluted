// Sound. The place's plate, and over it the estimated noise drawn as sound:
// inked rings rolling out from the ground (one per beat of the loudest layer,
// thicker and faster the louder the estimate) and a seismograph line along
// the bottom drawn from the soundscape (sound-synth.js). The soundscape is
// generated, starts muted, and plays only after "Sound on"; with audio
// running the line is the real analyser's waveform, without it the same
// layer levels drive a drawn one. 2D canvas; reduced motion: one still frame.
import { createSoundscape, levels } from './sound-synth.js';
import { parallax } from '../../ui/parallax.js';
import './sound.css';

const SHARE_KEYS = { major: 'major', minor: 'minor', rail: 'rail', airport: 'airport', pop: 'pop' };

export function mount(host, result, { still, hint, failed }) {
  const db = result.value ?? 0;
  const above = Math.max(0.0001, db - 35);
  const shares = { major: 0, minor: 0, rail: 0, airport: 0, pop: 0 };
  for (const i of result.inputs || []) if (SHARE_KEYS[i.key]) shares[i.key] = Math.max(0, i.effect) / above;
  const loud = Math.min(1, Math.max(0, (db - 35) / 40));
  const big = innerWidth > 1300;
  const wrap = document.createElement('div');
  wrap.className = 'so';
  wrap.innerHTML = `
    <div class="so-back"><img class="so-plate" alt="" width="1536" height="1024" src="/art/plates/${result.plate}${big ? '' : '-1280'}.webp"></div>
    <canvas class="so-canvas" aria-hidden="true"></canvas>
    <button class="so-toggle" type="button" aria-pressed="false" hidden>
      <span class="so-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="so-toggle-text">Sound off</span>
    </button>
    <p class="so-tally" hidden>~<span class="so-tally-n">${Math.round(db)}</span> dB(A) <span class="hp-tag hp-tag--estimate">Estimate</span></p>`;
  host.appendChild(wrap);
  const back = wrap.querySelector('.so-back');
  const canvas = wrap.querySelector('.so-canvas');
  const g = canvas.getContext('2d');
  const toggle = wrap.querySelector('.so-toggle');
  const tally = wrap.querySelector('.so-tally');
  const px = still ? null : parallax(wrap, [[back, 10]]);
  if (failed) wrap.classList.add('is-failed');

  let ctx = null;
  let scape = null;
  let muted = true;
  let raf = 0;
  let destroyed = false;
  let resting = false;
  let drawT = 0;
  const rings = [];
  let lastBeat = -1;
  const wave = new Uint8Array(1024);

  function ensureAudio() {
    if (ctx) return;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      scape = createSoundscape(ctx, { db, shares });
      scape.start();
    } catch (err) {
      console.warn('[sound] no WebAudio:', err);
      ctx = null;
      toggle.hidden = true;
    }
  }

  toggle.addEventListener('click', async () => {
    ensureAudio();
    if (!ctx) return;
    if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
    muted = !muted;
    scape.setMuted(muted);
    toggle.setAttribute('aria-pressed', String(!muted));
    toggle.querySelector('.so-toggle-text').textContent = muted ? 'Sound off' : 'Sound on';
    wrap.classList.toggle('is-audible', !muted);
    // Turning the sound on after the scene rested brings the picture back.
    if (!muted && resting) {
      resting = false;
      const t0 = performance.now() - drawT * 1000;
      const loop = (now) => { if (destroyed || resting) return; draw((now - t0) / 1000); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }
  });

  function draw(t) {
    drawT = t;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const L = scape ? scape.update(t) : levels(t, shares);
    const total = Math.min(1.4, L.major + L.minor + L.rail + L.airport + L.pop);
    // Rings from the ground: a new one every beat, beats quicker when loud.
    const beat = Math.floor(t / (1.4 - loud * 0.9));
    if (beat !== lastBeat) { lastBeat = beat; rings.push({ t0: t, a: 0.25 + total * 0.6 }); }
    const cx = w * 0.42, cy = h * 0.7;
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      const age = t - r.t0;
      const life = 3.2;
      if (age > life) { rings.splice(i, 1); continue; }
      const k = age / life;
      const rad = 40 + k * Math.max(w, h) * (0.45 + loud * 0.4);
      g.save();
      g.globalAlpha = (1 - k) * r.a;
      g.strokeStyle = '#2b2d3a';
      g.lineWidth = 1 + loud * 3 * (1 - k);
      g.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.04) {
        const wob = 1 + (0.015 + total * 0.05) * Math.sin(a * 9 + t * 4 + i);
        const x = cx + Math.cos(a) * rad * wob;
        const y = cy + Math.sin(a) * rad * wob * 0.32;
        a === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
      g.restore();
    }
    // The seismograph along the bottom.
    const base = h * 0.9;
    const amp = h * (0.02 + loud * 0.07);
    const band = g.createLinearGradient(0, base - amp * 2.4, 0, h);
    band.addColorStop(0, 'rgba(241,237,229,0)');
    band.addColorStop(0.45, 'rgba(241,237,229,0.55)');
    band.addColorStop(1, 'rgba(241,237,229,0.7)');
    g.fillStyle = band;
    g.fillRect(0, base - amp * 2.4, w, h - base + amp * 2.4);
    g.strokeStyle = '#2b2d3a';
    g.lineWidth = 1.5;
    g.beginPath();
    const live = scape && ctx.state === 'running';
    if (live) scape.analyser.getByteTimeDomainData(wave);
    for (let x = 0; x <= w; x += 2) {
      let v;
      if (live) v = (wave[Math.floor((x / w) * (wave.length - 1))] - 128) / 128 * 3;
      else {
        const u = x * 0.05;
        v = L.major * Math.sin(u * 0.7 + t * 6) * 0.8 + L.minor * Math.sin(u * 2.3 + t * 11) * 0.5
          + L.rail * Math.sin(u * 0.4 + t * 3) * Math.sin(u * 6 + t * 30) + L.airport * Math.sin(u * 1.3 + t * 8) * 0.9
          + L.pop * Math.sin(u * 5.1 + t * 17) * 0.4 + L.wind * Math.sin(u * 9 + t * 23) * 0.1;
      }
      const y = base + Math.max(-1.6, Math.min(1.6, v)) * amp;
      x === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }

  const ready = wrap.querySelector('.so-plate').decode().catch(() => {});

  return {
    play() {
      return ready.then(() => new Promise((resolve) => {
        if (destroyed) return resolve();
        tally.hidden = false;
        toggle.hidden = false;
        // A visit that arrived by a click can start audio muted right away
        // (the visual then follows the real waveform); otherwise the drawn one.
        if (navigator.userActivation?.hasBeenActive) ensureAudio();
        if (still) { draw(2.5); return resolve(); }
        const t0 = performance.now();
        let resolved = false;
        const tick = (now) => {
          if (destroyed) return;
          const t = (now - t0) / 1000;
          draw(t);
          if (t > 5 && !resolved) { resolved = true; resolve(); }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        hint?.show('Sound is off');
        setTimeout(() => hint?.hide(), 2400);
      }));
    },
    // The rings stop once the card is up unless the sound is on (then they
    // are the sound's picture, and the toggle is their pause).
    rest() { if (muted) { cancelAnimationFrame(raf); resting = true; } px?.destroy(); },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      px?.destroy();
      scape?.stop();
      ctx?.close().catch(() => {});
      wrap.remove();
    },
  };
}
