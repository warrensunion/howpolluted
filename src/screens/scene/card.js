// The one result card every scene ends on: the number, its grade, the tag
// that says what kind of number it is, what it means in a line, for an
// estimate the inputs that drove it, where every figure came from, and an
// optional plain-language explanation from the server's model. A failed
// source gets the same card with no number: its name and what went wrong.
import { BAND_SOURCES, GRADES } from '../../core/grades.js';
import { TYPE_INFO } from '../../core/types.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function bigNumber(r) {
  switch (r.kind) {
    case 'air': return { n: r.value.toFixed(1), unit: 'µg/m³', what: 'PM2.5, average of the last 24 hours' };
    case 'light': return { n: r.value < 10 ? r.value.toFixed(2) : Math.round(r.value).toString(), unit: '× natural', what: 'artificial sky brightness, as a share of the natural night sky' };
    case 'sound': return { n: Math.round(r.value).toString(), unit: 'dB(A)', what: 'estimated day-evening-night noise level (Lden)' };
    default: return { n: r.value < 10 ? r.value.toFixed(1) : Math.round(r.value).toString(), unit: '%', what: r.kind === 'water' ? 'estimated share of the surface covered by litter' : 'estimated share of the ground covered by litter' };
  }
}

const MEANING = {
  air: ['Within the WHO 24-hour guideline (15 µg/m³).', 'Above the WHO guideline, within its interim target 4 (25).', 'Above interim target 4, within interim target 3 (37.5).', 'Above interim target 3, within interim target 2 (50).', 'Above WHO interim target 2 (50 µg/m³).'],
  light: ['A pristine night sky.', 'Slightly brightened; the stars are still all there.', 'Polluted to an astronomer; the Milky Way fades.', 'The winter Milky Way is gone.', 'No Milky Way; the sky never gets truly dark.'],
  litter: ['Litter is rare here.', 'Some litter, mostly along paths and roads.', 'Litter you notice on a walk.', 'Litter in most places you look.', 'Heavily littered ground.'],
  sound: ['Well below the WHO road-noise guideline of 53 dB.', 'Below the WHO road-noise guideline of 53 dB.', 'Above the WHO guideline of 53 dB; traffic is always there.', 'Well above the guideline: busy roads or rail close by.', 'Very loud, like living beside a main road.'],
};

const CONFIDENCE = { high: 'every input was read', medium: 'one input could not be read', low: 'several inputs could not be read' };

export function renderCard(host, r, { explainEnabled, onReplay, onAnother, onNewPlace }) {
  const card = document.createElement('aside');
  card.className = 'sc-card';
  card.setAttribute('aria-labelledby', 'sc-card-title');
  const info = TYPE_INFO[r.kind];
  if (r.error) {
    const notYet = r.error.kind === 'not-available';
    card.innerHTML = `
      <p class="sc-card-kind">${esc(info.name)}</p>
      <h2 id="sc-card-title" class="sc-card-fail">${notYet ? 'Not available yet' : 'We couldn\'t get this number'}</h2>
      <p class="sc-card-line">${esc(r.error.source || 'A data source')}: ${esc(r.error.message)}</p>
      ${(r.error.failed || []).map((f) => `<p class="sc-card-small">${esc(f.source)}: ${esc(f.message)}</p>`).join('')}
      <p class="sc-card-small">No number is shown rather than a guess.</p>
      <div class="sc-card-actions">
        ${notYet ? '' : '<button class="hp-btn" data-act="retry" type="button"><span>Try again</span></button>'}
        <button class="hp-btn hp-btn--ghost" data-act="another" type="button"><span>Another kind</span></button>
      </div>`;
  } else {
    const b = bigNumber(r);
    const g = GRADES.indexOf(r.grade);
    const estimate = r.tag === 'Estimate';
    const inputs = (r.inputs || []).filter((i) => i.key !== 'base');
    card.innerHTML = `
      <p class="sc-card-kind">${esc(info.name)} <span class="hp-tag hp-tag--${r.tag.toLowerCase()}">${r.tag}</span></p>
      <h2 id="sc-card-title" class="sc-card-num"><span class="sc-card-n">${b.n}</span><span class="sc-card-unit">${b.unit}</span></h2>
      <p class="sc-card-what">${b.what}</p>
      <p class="sc-card-grade" data-g="${g}"><span class="sc-card-grade-word">${esc(r.grade)}</span> ${esc(MEANING[r.kind === 'water' ? 'litter' : r.kind][g])}</p>
      <p class="sc-card-small">Grade scale: ${esc(BAND_SOURCES[r.kind === 'water' ? 'litter' : r.kind])}.</p>
      ${estimate ? `
      <details class="sc-card-inputs"${innerWidth > 640 ? ' open' : ''}>
        <summary>What drove this estimate</summary>
        <p class="sc-card-small">No dataset measures ${r.kind === 'sound' ? 'noise' : 'litter'} at every point on Earth, so this is our open formula over real inputs (${esc(CONFIDENCE[r.confidence] || '')}).${r.kind !== 'sound' ? ' It is not a count of real litter.' : ''}</p>
        <dl>${inputs.map((i) => `<div><dt>${esc(i.label)}</dt><dd>${esc(i.display ?? '')}</dd><dd class="sc-card-eff">${i.effect >= 0 ? '+' : ''}${i.effect.toFixed(r.kind === 'sound' ? 1 : 2)} ${r.kind === 'sound' ? 'dB' : '%'}</dd></div>`).join('')}</dl>
        ${(r.missing || []).length ? `<p class="sc-card-small">Could not be read: ${esc(r.missing.join(', '))}.</p>` : ''}
      </details>` : ''}
      ${r.kind === 'air' && r.air ? (() => { const parts = [['PM10', r.air.pm10], ['NO₂', r.air.no2], ['ozone', r.air.o3]].filter(([, v]) => typeof v === 'number').map(([n, v]) => `${n} ${v} µg/m³`); return parts.length ? `<p class="sc-card-small">Also over the last 24 h: ${parts.join(', ')}.</p>` : ''; })() : ''}
      ${(r.failed || []).map((f) => `<p class="sc-card-small sc-card-failed">${esc(f.message)}, so its inputs were left out.</p>`).join('')}
      ${(r.notes || []).map((n) => `<p class="sc-card-small">${esc(n)}</p>`).join('')}
      <p class="sc-card-sources">Data: ${(r.sources || []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>${s.license ? ` (${esc(s.license)})` : ''}`).join('; ')}.</p>
      ${explainEnabled ? '<div class="sc-card-explain"><button class="hp-btn hp-btn--ghost" data-act="explain" type="button"><span>Explain this</span></button><p class="sc-card-ai" aria-live="polite"></p></div>' : ''}
      <div class="sc-card-actions">
        <button class="hp-btn" data-act="another" type="button"><span>Another kind</span></button>
        <button class="hp-btn hp-btn--ghost" data-act="replay" type="button"><span>Replay</span></button>
      </div>`;
  }
  const newPlace = document.createElement('button');
  newPlace.type = 'button';
  newPlace.className = 'sc-card-new';
  newPlace.textContent = 'Choose a new place';
  card.appendChild(newPlace);
  host.appendChild(card);
  requestAnimationFrame(() => card.classList.add('is-in'));

  card.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (e.target === newPlace) onNewPlace();
    if (act === 'another') onAnother();
    if (act === 'replay' || act === 'retry') onReplay();
    if (act === 'explain') explain(card, r);
  });
  return () => card.remove();
}

async function explain(card, r) {
  const btn = card.querySelector('[data-act="explain"]');
  const out = card.querySelector('.sc-card-ai');
  btn.disabled = true;
  out.textContent = 'Writing…';
  try {
    const res = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: r.kind, value: r.value, unit: r.unit, grade: r.grade, tag: r.tag,
        inputs: (r.inputs || []).filter((i) => i.key !== 'base'),
        place: r.place,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || 'The explanation is not available right now.');
    out.textContent = body.text;
    out.insertAdjacentHTML('beforeend', '<span class="sc-card-small"> Written by an AI model from the numbers above.</span>');
    btn.remove();
  } catch (err) {
    out.textContent = err.message;
    btn.disabled = false;
  }
}
