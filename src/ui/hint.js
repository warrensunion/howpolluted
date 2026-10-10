// The trailing word-disc ("Drag", "Click") that teaches each scene, as on the
// reference. It follows the pointer with a little lag (a lerp per frame) so it
// reads as a companion, never as the cursor itself. One per screen; destroy()
// removes it and its listeners.
import { reducedMotion } from '../core/env.js';

export function createHint(root = document.body) {
  const el = document.createElement('div');
  el.className = 'hp-hint';
  el.setAttribute('aria-hidden', 'true');
  root.appendChild(el);
  let tx = innerWidth / 2;
  let ty = innerHeight / 2;
  let x = tx;
  let y = ty;
  let raf = 0;
  const still = reducedMotion();
  const onMove = (e) => { tx = e.clientX + 46; ty = e.clientY + 46; };
  addEventListener('pointermove', onMove, { passive: true });
  let on = false;
  // The loop runs only while the disc is shown (and a beat after, for the fade).
  const tick = () => {
    const k = still ? 1 : 0.18;
    x += (tx - x) * k;
    y += (ty - y) * k;
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    raf = on ? requestAnimationFrame(tick) : 0;
  };
  return {
    show(text) {
      el.textContent = text;
      el.classList.add('is-on');
      if (!on) { on = true; x = tx; y = ty; cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }
    },
    hide() { el.classList.remove('is-on'); on = false; },
    destroy() {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
      el.remove();
    },
  };
}
