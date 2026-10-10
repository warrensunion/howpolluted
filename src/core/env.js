// The only file that calls matchMedia or probes WebGL, so "reduced motion" and
// "no WebGL" mean one thing everywhere and the shoot script can force both
// (?motion=reduce, ?gl=0) without each screen reading the URL itself.
const q = new URLSearchParams(location.search);
const mq = matchMedia('(prefers-reduced-motion: reduce)');

export function reducedMotion() {
  if (q.get('motion') === 'reduce') return true;
  if (q.get('motion') === 'full') return false;
  return mq.matches;
}

export function onReducedMotionChange(fn) {
  const h = () => fn(reducedMotion());
  mq.addEventListener('change', h);
  return () => mq.removeEventListener('change', h);
}

let glCache;
export function webgl() {
  if (q.get('gl') === '0') return false;
  if (glCache !== undefined) return glCache;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    glCache = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    glCache = false;
  }
  return glCache;
}

export function isPhone() {
  return matchMedia('(max-width: 640px)').matches;
}

export function devFlag(name) {
  return import.meta.env?.DEV ? q.get(name) : null;
}
