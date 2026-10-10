// Boot: the loader over one router on #app. The loader counts the first
// screen's real assets (three.js, the globe's map, the fonts); screens are
// lazy chunks, so the globe is the only heavy thing a first visit downloads.
import './styles/base.css';
import './ui/ui.css';
import { createRouter } from './core/router.js';
import { reducedMotion } from './core/env.js';
import { markEntered } from './core/boot.js';
import { createLoader } from './ui/loader.js';

if (reducedMotion()) document.documentElement.classList.add('hp-still');

const screens = {
  globe: () => import('./screens/globe/index.js'),
  detect: () => import('./screens/detect/index.js'),
  scene: () => import('./screens/scene/index.js'),
};

const app = document.getElementById('app');

function preload(onProgress) {
  const big = innerWidth > 900;
  const jobs = [
    import('three'),
    import('./screens/globe/globe.js'),
    fetch(big ? '/globe/earth-4k.webp' : '/globe/earth-2k.webp').then((r) => r.blob()),
    document.fonts.ready,
  ];
  let done = 0;
  return Promise.allSettled(jobs.map((j) => Promise.resolve(j).finally(() => onProgress(++done / jobs.length))));
}

// ?intro=0 skips the loader (deep links in tests and shots).
if (new URLSearchParams(location.search).get('intro') === '0') markEntered();
else createLoader(document.body, { load: preload, onEnter: markEntered });
createRouter(app, screens).start();
