// Air. The place's plate starts clear; then the haze rises to the level the
// 24-hour PM2.5 gives: two painted smog bands drift in at the horizon, a
// brown-grey haze veils the whole view, and fine dust (WebGL points, inked
// dots in three depths) thickens in the air. Everything scales with one
// number, h = (PM2.5 / 75)^0.8 (75 µg/m³ is WHO's highest interim target, the
// "worst" end of the scale). Without WebGL the dust is a CSS stipple; under
// reduced motion the end state is drawn at once. ?pm= forces a level (dev).
import { webgl, devFlag } from '../../core/env.js';
import { parallax } from '../../ui/parallax.js';
import './air.css';

const RISE = 4.2; // s

export function mount(host, result, { still, hint, failed }) {
  const forced = Number(devFlag('pm'));
  const pm = forced > 0 ? forced : result.value ?? 0;
  const h = Math.min(1, Math.pow(Math.max(0, pm) / 75, 0.8));
  const big = innerWidth > 1300;
  const wrap = document.createElement('div');
  wrap.className = 'ar';
  wrap.style.setProperty('--h', '0');
  wrap.innerHTML = `
    <div class="ar-back"><img class="ar-plate" alt="" width="1536" height="1024" src="/art/plates/${result.plate}${big ? '' : '-1280'}.webp"></div>
    <img class="ar-smog ar-smog--far" alt="" width="1536" height="1024" src="/art/layers/smog-1.webp">
    <div class="ar-haze"></div>
    <img class="ar-smog ar-smog--near" alt="" width="1536" height="1024" src="/art/layers/smog-2.webp">
    <div class="ar-dust" aria-hidden="true"></div>
    <p class="ar-tally" hidden>PM2.5 <span class="ar-tally-n">0.0</span> µg/m³ <span class="hp-tag hp-tag--modelled">Modelled</span></p>`;
  host.appendChild(wrap);
  const back = wrap.querySelector('.ar-back');
  const far = wrap.querySelector('.ar-smog--far');
  const near = wrap.querySelector('.ar-smog--near');
  const dustHost = wrap.querySelector('.ar-dust');
  const tally = wrap.querySelector('.ar-tally');
  const tallyN = wrap.querySelector('.ar-tally-n');
  const px = still ? null : parallax(wrap, [[back, 8], [far, 14], [near, 30], [dustHost, 40]]);
  if (failed) wrap.classList.add('is-failed');

  let dust = null;
  let raf = 0;
  let destroyed = false;
  let level = 0;

  async function makeDust() {
    if (failed) return;
    if (!webgl()) {
      console.info('[air] no WebGL: dust drawn as a CSS stipple');
      dustHost.classList.add('ar-dust--css');
      return;
    }
    try {
      const THREE = await import('three');
      if (destroyed) return;
      dust = createDust(THREE, dustHost, h);
    } catch (err) {
      console.warn('[air] WebGL dust failed, using the CSS stipple:', err);
      dustHost.classList.add('ar-dust--css');
    }
  }

  function setLevel(k) {
    level = k;
    wrap.style.setProperty('--h', (h * k).toFixed(4));
    dust?.setLevel(h * k);
    tallyN.textContent = (pm * k).toFixed(1);
  }

  const ready = Promise.all([
    wrap.querySelector('.ar-plate').decode().catch(() => {}),
    makeDust(),
  ]);

  return {
    play() {
      return ready.then(() => new Promise((resolve) => {
        if (destroyed) return resolve();
        tally.hidden = false;
        if (still) { setLevel(1); dust?.render(0); return resolve(); }
        const t0 = performance.now();
        let resolved = false;
        const tick = (now) => {
          if (destroyed) return;
          const t = (now - t0) / 1000;
          const k = Math.min(1, t / RISE);
          setLevel(1 - Math.pow(1 - k, 3));
          dust?.render(t);
          if (k >= 1 && !resolved) { resolved = true; resolve(); }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        hint?.show('Move to look');
        setTimeout(() => hint?.hide(), 2400);
      }));
    },
    rest() { cancelAnimationFrame(raf); px?.destroy(); wrap.classList.add('is-rest'); },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      px?.destroy();
      dust?.destroy();
      wrap.remove();
    },
  };
}

// Dust: three depth layers of round inked points drifting on slow sines.
function createDust(THREE, host, h) {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
  const MAX = 9000;
  const pos = new Float32Array(MAX * 3);
  const seed = new Float32Array(MAX);
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < MAX; i++) {
    pos[i * 3] = rnd() * 2.4 - 1.2;
    pos[i * 3 + 1] = rnd() * 2.2 - 1.1;
    pos[i * 3 + 2] = rnd(); // depth 0 far .. 1 near
    seed[i] = rnd() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    uniforms: { t: { value: 0 }, dpr: { value: renderer.getPixelRatio() }, level: { value: 0 }, aspect: { value: 1 } },
    vertexShader: `
      attribute float seed;
      uniform float t; uniform float dpr; uniform float level; uniform float aspect;
      varying float vA; varying float vD;
      void main() {
        vec3 p = position;
        float d = p.z;
        p.x += sin(t * (0.05 + d * 0.12) + seed) * 0.08 + t * 0.012 * (0.4 + d);
        p.x = mod(p.x + 1.2, 2.4) - 1.2;
        p.y += cos(t * (0.07 + d * 0.1) + seed * 1.3) * 0.05;
        gl_Position = vec4(p.x, p.y, 0.0, 1.0);
        gl_PointSize = (1.2 + d * d * 4.5) * dpr;
        // points switch on in order of their seed as the level rises
        vA = step(seed / 100.0, level) * (0.35 + d * 0.5);
        vD = d;
      }`,
    fragmentShader: `
      varying float vA; varying float vD;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        if (r > 0.5) discard;
        float ink = smoothstep(0.5, 0.35, r);
        vec3 col = mix(vec3(0.42, 0.38, 0.33), vec3(0.17, 0.18, 0.23), vD);
        gl_FragColor = vec4(col, ink * vA);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  scene.add(points);
  function resize() {
    renderer.setSize(host.clientWidth, host.clientHeight, false);
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  return {
    setLevel(l) { mat.uniforms.level.value = l; },
    render(t) { mat.uniforms.t.value = t; renderer.render(scene, camera); },
    destroy() {
      ro.disconnect();
      geo.dispose();
      mat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
