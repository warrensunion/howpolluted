// #/at/<lat>,<lon>: what the ground is at the point, then the five kinds of
// pollution to look at. The answer comes from /api/terrain (WorldCover), and
// the screen shows the matching painted plate behind it (land, snow or water,
// with its foreground layer) so the next scene is already half there. The
// card says the real class, how sure the read is and where it came from;
// a failed read says so and offers a retry, never a guess.
import { formatAt } from '../../core/coords.js';
import { reducedMotion } from '../../core/env.js';
import { coverOut, coverIn } from '../../ui/cover.js';
import { parallax } from '../../ui/parallax.js';
import { TYPE_INFO, plateIsExact } from '../../core/types.js';
import './detect.css';


const fmt = (v, pos, neg) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;

export default function detectScreen(root, { go, params }) {
  const { lat, lon } = params;
  const at = formatAt({ lat, lon });
  const el = document.createElement('section');
  el.className = 'dt is-loading';
  el.innerHTML = `
    <div class="dt-world" aria-hidden="true">
      <img class="dt-plate" alt="" width="1536" height="1024">
      <img class="dt-fg" alt="" width="1536" height="1024">
    </div>
    <a class="dt-back" href="#/">&larr; Globe</a>
    <div class="dt-card">
      <p class="dt-where">${fmt(lat, 'N', 'S')}, ${fmt(lon, 'E', 'W')}</p>
      <div class="dt-read" aria-live="polite">
        <p class="dt-reading">Reading the ground here&hellip;</p>
      </div>
      <nav class="dt-pick" aria-label="Choose a kind of pollution" hidden>
        <h2 class="dt-pick-title">What do you want to see?</h2>
        <ul>${Object.entries(TYPE_INFO).map(([k, t]) => `
          <li><a class="dt-type" href="#/at/${at}/${k}" data-type="${k}">
            <span class="dt-type-name">${t.name}</span>
            <span class="dt-type-line">${t.line}</span>
            <span class="hp-tag hp-tag--${t.tag.toLowerCase()}">${t.tag}</span>
          </a></li>`).join('')}
        </ul>
      </nav>
    </div>`;
  root.appendChild(el);
  coverOut();

  const read = el.querySelector('.dt-read');
  const pick = el.querySelector('.dt-pick');
  const plate = el.querySelector('.dt-plate');
  const fg = el.querySelector('.dt-fg');
  const world = el.querySelector('.dt-world');
  const ctl = new AbortController();
  let alive = true;
  const px = reducedMotion() ? null : parallax(world, [[plate, 10], [fg, 26]]);

  el.querySelectorAll('.dt-type').forEach((a) => a.addEventListener('click', async (e) => {
    e.preventDefault();
    const r = a.getBoundingClientRect();
    await coverIn({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    if (alive) go(`/at/${at}/${a.dataset.type}`);
  }));

  function showPlate(name) {
    const big = innerWidth > 1300;
    plate.src = `/art/plates/${name}${big ? '' : '-1280'}.webp`;
    fg.src = `/art/layers/fg-${name}.webp`;
    fg.onerror = () => { fg.hidden = true; };
    const ready = () => el.classList.add('has-world');
    if (plate.complete && plate.naturalWidth) ready(); else plate.onload = ready;
  }

  async function load() {
    el.classList.add('is-loading');
    read.innerHTML = '<p class="dt-reading">Reading the ground here&hellip;</p>';
    try {
      const res = await fetch(`/api/terrain?lat=${lat}&lon=${lon}`, { signal: ctl.signal });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(body.message || `The land-cover service answered ${res.status}.`), { source: body.source });
      if (!alive) return;
      showPlate(body.plate);
      const sure = body.agreement === null
        ? body.note
        : `${Math.round(body.agreement * 100)}% of the ${body.pixels} pixels (10 m each) around this point agree.`;
      const shown = body.code === null ? `<p class="dt-plate-note">Shown on our ${body.plate} scene.</p>` : plateIsExact(body.code, body.plate) ? '' : `<p class="dt-plate-note">Shown on our ${body.plate} scene.</p>`;
      read.innerHTML = `
        ${body.agreement === null ? '' : '<p class="dt-kicker"><span class="hp-tag hp-tag--measured">Measured</span></p>'}
        <h1 class="dt-class">${body.label}</h1>
        <p class="dt-sure">${sure}</p>
        ${shown}
        <p class="dt-source">Land cover: <a href="${body.source.url}" target="_blank" rel="noopener">${body.source.name}</a> (${body.source.license})</p>`;
      pick.hidden = false;
      el.classList.remove('is-loading');
      el.dataset.plate = body.plate;
    } catch (err) {
      if (!alive || err.name === 'AbortError') return;
      read.innerHTML = `
        <h1 class="dt-class dt-class--fail">We couldn't read the ground</h1>
        <p class="dt-sure">${err.source ? `${err.source}: ` : ''}${err.message}</p>
        <p class="dt-fail-row"><button class="hp-btn" type="button"><span>Try again</span></button></p>`;
      read.querySelector('button').addEventListener('click', load);
      el.classList.remove('is-loading');
      el.classList.add('is-failed');
    }
  }
  load();

  return {
    destroy() {
      alive = false;
      ctl.abort();
      px?.destroy();
      el.remove();
    },
  };
}
