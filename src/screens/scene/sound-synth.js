// The Sound scene's soundscape, generated (no recordings): one noise source
// per kind of noise the estimate counts - major roads (a low rumble with cars
// passing), other roads (lighter swishes), rail (a train every ~20 s), an
// airport (a jet sweeping by every ~30 s), people (a murmur) - over a quiet
// wind. `levels(t)` is the single source of truth: it gives each layer's
// loudness at time t from the estimate's shares, the audio follows it, and
// the visual reads it too, so the picture moves the same with the sound off,
// or when the browser has not let audio start.
//
// layers: shares 0..1 per layer (their part of the dB above the quiet
// baseline); db: the estimate. Output starts muted.

export const LAYERS = ['major', 'minor', 'rail', 'airport', 'pop'];

export function levels(t, shares) {
  const car = (period, offset) => Math.pow(Math.max(0, Math.sin(((t + offset) / period) * Math.PI * 2)), 6);
  const pulse = (period, len, offset) => {
    const p = ((t + offset) % period) / len;
    return p < 1 ? Math.sin(p * Math.PI) : 0;
  };
  return {
    wind: 0.25 + 0.1 * Math.sin(t * 0.3),
    major: shares.major * (0.75 + 0.25 * car(3.1, 0) + 0.15 * car(4.7, 1.3)),
    minor: shares.minor * (0.35 + 0.65 * Math.max(car(5.3, 2), car(7.9, 0.4))),
    rail: shares.rail * pulse(20, 9, 4) * (0.85 + 0.15 * Math.sin(t * 38)),
    airport: shares.airport * pulse(30, 13, 8),
    pop: shares.pop * (0.6 + 0.4 * Math.abs(Math.sin(t * 1.7) * Math.sin(t * 2.9))),
  };
}

// dB(A) 30..80 -> output gain; loud enough to hear the difference, never
// loud enough to startle (the toggle is the only way sound starts).
export const masterGain = (db) => 0.03 + 0.42 * Math.min(1, Math.max(0, (db - 30) / 50)) ** 1.4;

function noiseBuffer(ctx, kind) {
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w * 0.5;
  }
  return buf;
}

export function createSoundscape(ctx, { db, shares }) {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.8;
  const master = ctx.createGain();
  master.gain.value = 0;
  analyser.connect(master).connect(ctx.destination);
  const brown = noiseBuffer(ctx, 'brown');
  const white = noiseBuffer(ctx, 'white');
  const nodes = {};
  const sources = [];
  const make = (name, buf, type, freq, q = 0.8) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(analyser);
    sources.push(src);
    nodes[name] = { g, f };
  };
  make('wind', white, 'highpass', 2500, 0.3);
  make('major', brown, 'lowpass', 380);
  make('minor', white, 'bandpass', 900, 0.6);
  make('rail', brown, 'lowpass', 220);
  make('airport', white, 'bandpass', 1600, 0.9);
  make('pop', white, 'bandpass', 1800, 2.2);
  const WEIGHT = { wind: 0.05, major: 0.9, minor: 0.35, rail: 1.0, airport: 0.5, pop: 0.12 };
  let started = false;
  return {
    analyser,
    update(t) {
      const L = levels(t, shares);
      const now = ctx.currentTime;
      for (const [k, n] of Object.entries(nodes)) n.g.gain.setTargetAtTime(L[k] * WEIGHT[k], now, 0.08);
      // the jet's pitch falls as it passes
      nodes.airport.f.frequency.setTargetAtTime(500 + 1600 * (1 - ((t + 8) % 30) / 13), now, 0.2);
      return L;
    },
    start() {
      if (started) return;
      started = true;
      for (const s of sources) s.start();
    },
    setMuted(m) {
      master.gain.setTargetAtTime(m ? 0 : masterGain(db), ctx.currentTime, 0.15);
    },
    stop() {
      for (const s of sources) { try { s.stop(); } catch {} }
      analyser.disconnect();
      master.disconnect();
    },
  };
}
