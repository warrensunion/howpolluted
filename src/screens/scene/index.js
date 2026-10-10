// #/at/<lat>,<lon>/<kind>: gathers the kind's number (data.js), then plays
// that kind's scene and lands on the shared card. A scene module is
// { mount(host, result, { still }) -> { play(): Promise, destroy() } }; the
// shell owns the title label, the hint, the loading line and the card, the
// scene owns only its picture. A failed number skips the animation: the plate
// stands still under the card that says what failed.
import { formatAt } from '../../core/coords.js';
import { reducedMotion, devFlag } from '../../core/env.js';
import { gradeFor } from '../../core/grades.js';
import { TYPE_INFO } from '../../core/types.js';
import { coverOut, coverIn } from '../../ui/cover.js';
import { createHint } from '../../ui/hint.js';
import { loadResult } from './data.js';
import { renderCard } from './card.js';
import './scene.css';

const MODULES = {
  litter: () => import('./litter.js'),
  water: () => import('./litter.js'),
  air: () => import('./air.js'),
  light: () => import('./light.js'),
  sound: () => import('./sound.js'),
};

let explainEnabled = null;
async function canExplain() {
  if (explainEnabled === null) {
    explainEnabled = fetch('/api/explain').then((r) => r.json()).then((b) => !!b.enabled).catch(() => false);
  }
  return explainEnabled;
}

export default function sceneScreen(root, { go, params }) {
  const { lat, lon, type } = params;
  const still = reducedMotion();
  const info = TYPE_INFO[type];
  const el = document.createElement('section');
  el.className = `sc sc--${type}`;
  el.innerHTML = `
    <div class="sc-world"></div>
    <a class="sc-back" href="#/at/${formatAt({ lat, lon })}">&larr; ${lat.toFixed(2)}, ${lon.toFixed(2)}</a>
    <h1 class="sc-title" aria-label="${info.name}">${[...info.name.toUpperCase()].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('')}</h1>
    <p class="sc-loading" role="status">Gathering the data&hellip;</p>`;
  root.appendChild(el);
  const world = el.querySelector('.sc-world');
  const hint = createHint(el);
  let alive = true;
  let scene = null;
  let closeCard = null;
  let result = null;

  const leave = async (path) => {
    await coverIn();
    if (alive) go(path);
  };

  async function run() {
    closeCard?.();
    closeCard = null;
    scene?.destroy();
    scene = null;
    el.classList.remove('is-done');
    el.classList.add('is-loading');
    const [r, mod, explainOn] = await Promise.all([
      result && !result.error ? result : loadResult(type, lat, lon),
      MODULES[type](),
      canExplain(),
    ]);
    if (!alive) return;
    result = { ...r, place: { lat, lon } };
    // Dev builds only: preview the Light scene before the atlas is built.
    const forced = type === 'light' ? Number(devFlag('ratio')) : 0;
    if (forced > 0) result = { ...result, error: undefined, value: forced, unit: '× natural', grade: gradeFor('light', forced).grade, sources: [{ name: 'DEV PREVIEW (?ratio=), not data', url: '#' }] };
    el.classList.remove('is-loading');
    coverOut();
    el.classList.add('is-titled');
    scene = mod.mount(world, result, { still, hint, failed: !!result.error });
    if (!result.error) await scene.play();
    if (!alive) return;
    el.classList.add('is-done');
    hint.hide();
    // Endless motion stops once the card is up (dust, bobbing, rings), so
    // nothing moves on its own for longer than the scene itself.
    setTimeout(() => { if (alive) scene?.rest?.(); }, still ? 0 : 4000);
    closeCard = renderCard(el, result, {
      explainEnabled: explainOn,
      onReplay: () => { if (result.error) result = null; run(); },
      onAnother: () => leave(`/at/${formatAt({ lat, lon })}`),
      onNewPlace: () => leave('/'),
    });
  }
  run().catch((err) => {
    console.error('[scene]', err);
    el.querySelector('.sc-loading').textContent = 'Something went wrong drawing this scene.';
  });

  return {
    destroy() {
      alive = false;
      scene?.destroy();
      closeCard?.();
      hint.destroy();
      el.remove();
    },
  };
}
