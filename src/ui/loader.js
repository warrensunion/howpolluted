// The loader and the way in, after the reference's: a slate wash, one inked
// line that draws itself upward as the assets arrive (the progress bar), then
// a paper disc pops out of it with the wordmark. Hovering the disc swells it;
// clicking (or Enter / Space) floods the screen with paper and hands over to
// the globe. The disc is a real button so keyboards and screen readers get
// the same way in. Timings are the TEARDOWN's measured ones.
import { reducedMotion } from '../core/env.js';
import { createHint } from './hint.js';
import './loader.css';

// A hand-wobbled vertical stroke (drawn once, then revealed by dashoffset).
const LINE = 'M60 300 C 58 262, 64 240, 61 210 S 56 160, 60 128 S 65 70, 60 40 S 58 12, 60 0';

export function createLoader(root, { load, onEnter }) {
  const still = reducedMotion();
  const el = document.createElement('div');
  el.className = 'hp-loader';
  el.innerHTML = `
    <svg class="hp-loader__line" viewBox="0 0 120 300" aria-hidden="true">
      <path class="hp-loader__ghost" d="${LINE}" />
      <path class="hp-loader__ink" d="${LINE}" pathLength="1" />
    </svg>
    <p class="hp-loader__pct" aria-live="polite"><span>0</span>%</p>
    <button class="hp-loader__disc" type="button" aria-label="Enter HowPolluted" hidden>
      <span class="hp-loader__word">HowPolluted</span>
    </button>
    <p class="hp-loader__sound">Pick a place. See its pollution.</p>`;
  root.appendChild(el);
  const ink = el.querySelector('.hp-loader__ink');
  const pct = el.querySelector('.hp-loader__pct span');
  const disc = el.querySelector('.hp-loader__disc');
  const hint = createHint(el);
  let shown = 0;
  let target = 0;
  let raf = 0;
  let done = false;

  const draw = () => {
    shown += (target - shown) * (still ? 1 : 0.08);
    ink.style.strokeDashoffset = String(1 - shown);
    pct.textContent = String(Math.round(shown * 100));
    if (done && shown > 0.995) return revealDisc();
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  load((p) => { target = Math.max(target, Math.min(1, p)); })
    .catch((err) => console.warn('[loader] some assets failed to load', err))
    .finally(() => { target = 1; done = true; });

  function revealDisc() {
    el.classList.add('is-loaded');
    disc.hidden = false;
    requestAnimationFrame(() => disc.classList.add('is-in'));
    disc.addEventListener('pointerenter', () => hint.show('Enter'));
    disc.addEventListener('pointerleave', () => hint.hide());
    disc.addEventListener('click', enter, { once: true });
    setTimeout(() => disc.focus({ preventScroll: true }), still ? 0 : 700);
  }

  function enter() {
    hint.hide();
    el.classList.add('is-entering');
    const finish = () => {
      onEnter?.();
      el.classList.add('is-gone');
      setTimeout(() => destroy(), still ? 0 : 700);
    };
    if (still) finish();
    else setTimeout(finish, 900);
  }

  function destroy() {
    cancelAnimationFrame(raf);
    hint.destroy();
    el.remove();
  }

  return { destroy };
}
