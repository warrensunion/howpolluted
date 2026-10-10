// The hand-off between two screens: a paper disc that grows from a point to
// cover the screen (the reference's flood), outlives the screen swap because
// it lives on <body>, and is lifted by whichever screen mounts next. One cover
// at a time; reduced motion makes it a short cross-fade.
import { reducedMotion } from '../core/env.js';
import './cover.css';

let el = null;

export function coverIn({ x = innerWidth / 2, y = innerHeight / 2, color = 'var(--paper)' } = {}) {
  el?.remove();
  el = document.createElement('div');
  el.className = 'hp-cover';
  el.style.setProperty('--x', `${x}px`);
  el.style.setProperty('--y', `${y}px`);
  el.style.setProperty('--c', color);
  el.style.setProperty('--r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 4}px`);
  if (reducedMotion()) el.classList.add('is-still');
  document.body.appendChild(el);
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      el.classList.add('is-in');
      setTimeout(resolve, reducedMotion() ? 200 : 650);
    });
  });
}

export function coverOut() {
  const c = el;
  if (!c) return;
  el = null;
  c.classList.add('is-out');
  setTimeout(() => c.remove(), reducedMotion() ? 200 : 700);
}
