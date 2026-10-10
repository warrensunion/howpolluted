// Boot: one router over #app. Screens are lazy chunks so the globe (three.js)
// is the only heavy thing the first visit downloads.
import './styles/base.css';
import { createRouter } from './core/router.js';

const screens = {
  globe: () => import('./screens/globe/index.js'),
  detect: () => import('./screens/detect/index.js'),
  scene: () => import('./screens/scene/index.js'),
};

createRouter(document.getElementById('app'), screens).start();
