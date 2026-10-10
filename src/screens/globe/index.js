// Home: the globe on the left, the question and the ways to choose a place
// on the right (on a phone, globe above, panel below). Three ways in - click
// the globe, type coordinates, or use the device's location - all end the
// same way: a pin, the globe turns to it, the paper floods from the pin, and
// the detect screen takes over. Without WebGL the globe is the flat inked map,
// clickable the same way.
import { formatAt, parseAt } from '../../core/coords.js';
import { reducedMotion, webgl } from '../../core/env.js';
import { entered } from '../../core/boot.js';
import { createHint } from '../../ui/hint.js';
import { coverIn, coverOut } from '../../ui/cover.js';
import './globe.css';

export default function globeScreen(root, { go, params }) {
  const still = reducedMotion();
  const el = document.createElement('section');
  el.className = 'gl';
  el.innerHTML = `
    <div class="gl-stage">
      <div class="gl-wing gl-wing--l" aria-hidden="true"><img src="/art/plates/snow-1280.webp" alt="" width="1280" height="853"></div>
      <div class="gl-wing gl-wing--r" aria-hidden="true"><img src="/art/plates/water-1280.webp" alt="" width="1280" height="853"></div>
      <div class="gl-orb"></div>
    </div>
    <div class="gl-panel">
      <h1 class="gl-title">How polluted<br>is it here?</h1>
      <p class="gl-lede">Spin the globe and drop a pin. We read the ground there, then show its litter, water, air, light and sound.</p>
      <form class="gl-form" novalidate>
        <label class="gl-label" for="gl-at">Latitude, longitude</label>
        <div class="gl-row">
          <input id="gl-at" class="gl-input" name="at" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="43.65, -79.38…" aria-describedby="gl-msg">
          <button class="hp-btn" type="submit"><span>Go</span></button>
        </div>
        <button class="hp-btn hp-btn--ghost gl-locate" type="button"><span>Use my location</span></button>
        <p class="gl-msg" id="gl-msg" role="status"></p>
      </form>
      <p class="gl-credit">Map: Natural Earth. Every number is labelled Measured, Modelled or Estimate.</p>
    </div>`;
  root.appendChild(el);
  coverOut();

  const orb = el.querySelector('.gl-orb');
  const form = el.querySelector('.gl-form');
  const input = el.querySelector('#gl-at');
  const msg = el.querySelector('#gl-msg');
  const hint = createHint(el);
  let globe = null;
  let flat = null;
  let leaving = false;
  let alive = true;

  if (params.error) msg.textContent = params.error;

  async function choose(p) {
    if (leaving) return;
    leaving = true;
    hint.hide();
    globe?.setPin(p);
    flat?.setPin(p);
    if (globe) await globe.flyTo(p);
    if (!alive) return;
    const r = orb.getBoundingClientRect();
    await coverIn({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    if (alive) go(`/at/${formatAt(p)}`);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = parseAt(input.value);
    if (!p) {
      msg.textContent = 'Type a latitude and a longitude, like 43.65, -79.38.';
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    msg.textContent = '';
    choose(p);
  });

  el.querySelector('.gl-locate').addEventListener('click', () => {
    if (!navigator.geolocation) { msg.textContent = 'This browser cannot share a location. Type coordinates instead.'; return; }
    msg.textContent = 'Asking for your location…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        msg.textContent = '';
        const p = { lat: +pos.coords.latitude.toFixed(4), lon: +pos.coords.longitude.toFixed(4) };
        input.value = `${p.lat}, ${p.lon}`;
        choose(p);
      },
      (err) => {
        msg.textContent = err.code === err.PERMISSION_DENIED
          ? 'Location was not shared. Click the globe or type coordinates instead.'
          : 'Your location could not be found. Click the globe or type coordinates instead.';
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  });

  const onHover = (what) => {
    if (leaving) return;
    if (what === 'drag') hint.show('Drag');
    else if (what === 'earth') hint.show('Click');
    else hint.hide();
  };

  (async () => {
    if (webgl()) {
      try {
        const [{ createGlobe }, THREE] = await Promise.all([import('./globe.js'), import('three')]);
        const tex = await new THREE.TextureLoader().loadAsync(innerWidth > 900 ? '/globe/earth-4k.webp' : '/globe/earth-2k.webp');
        if (!alive) { tex.dispose(); return; }
        const canvas = document.createElement('canvas');
        canvas.className = 'gl-canvas';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'A globe you can spin. Click a place to choose it.');
        orb.appendChild(canvas);
        globe = createGlobe(canvas, { texture: tex, onPick: choose, onHover, reducedMotion: still });
      } catch (err) {
        console.warn('[globe] WebGL globe failed, using the flat map:', err);
        globe = null;
      }
    } else {
      console.info('[globe] no WebGL: using the flat map');
    }
    if (!globe && alive) flat = flatMap(orb, choose, onHover);
    await entered;
    if (alive) requestAnimationFrame(() => el.classList.add('is-in'));
  })();

  return {
    destroy() {
      alive = false;
      globe?.destroy();
      flat?.destroy();
      hint.destroy();
      el.remove();
    },
  };
}

// The fallback: the same inked map, flat; a click maps straight to lat/lon.
function flatMap(host, onPick, onHover) {
  const wrap = document.createElement('div');
  wrap.className = 'gl-flat';
  wrap.innerHTML = '<img src="/globe/earth-2k.webp" alt="A world map. Click a place to choose it." draggable="false"><span class="gl-flat-pin" hidden></span>';
  host.appendChild(wrap);
  const img = wrap.querySelector('img');
  const pin = wrap.querySelector('.gl-flat-pin');
  img.addEventListener('pointermove', () => onHover('earth'));
  img.addEventListener('pointerleave', () => onHover(null));
  img.addEventListener('click', (e) => {
    const r = img.getBoundingClientRect();
    onPick({ lat: +(90 - ((e.clientY - r.top) / r.height) * 180).toFixed(4), lon: +(((e.clientX - r.left) / r.width) * 360 - 180).toFixed(4) });
  });
  return {
    setPin({ lat, lon }) {
      pin.hidden = false;
      pin.style.left = `${((lon + 180) / 360) * 100}%`;
      pin.style.top = `${((90 - lat) / 180) * 100}%`;
    },
    destroy() { wrap.remove(); },
  };
}
