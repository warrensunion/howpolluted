// Hash routing, because the app is one static page on Vercel and every state
// (point, pollution type) must survive a reload or a shared link. A screen is
// (root, { go, params }) => { destroy() }; the old one is destroyed before the
// new one is built, so two WebGL contexts never live at once.
import { parseAt } from './coords.js';

export const TYPES = ['litter', 'water', 'air', 'light', 'sound'];

export function matchRoute(hash) {
  const path = String(hash || '').replace(/^#/, '') || '/';
  const m = /^\/at\/([^/]+)(?:\/([a-z]+))?\/?$/.exec(path);
  if (!m) return { name: 'globe', params: {} };
  let raw;
  try { raw = decodeURIComponent(m[1]); } catch { raw = ''; }
  const point = parseAt(raw);
  if (!point) return { name: 'globe', params: { error: 'Those coordinates are not on Earth.' } };
  if (!m[2]) return { name: 'detect', params: { ...point } };
  if (!TYPES.includes(m[2])) return { name: 'globe', params: {} };
  return { name: 'scene', params: { ...point, type: m[2] } };
}

export function createRouter(root, screens) {
  let current = null;
  let token = 0;

  function go(path) {
    const next = path.startsWith('#') ? path : `#${path}`;
    if (location.hash === next) render();
    else location.hash = next;
  }

  async function render() {
    const my = ++token;
    const { name, params } = matchRoute(location.hash);
    if (current) {
      current.destroy();
      current = null;
    }
    root.replaceChildren();
    const load = screens[name];
    const screen = typeof load === 'function' && load.length === 0 ? (await load()).default : load;
    if (my !== token) return;
    current = screen(root, { go, params });
  }

  return {
    go,
    start() {
      addEventListener('hashchange', render);
      render();
    },
  };
}
