// The litter scene's pile must cover the share of the ground the estimate
// says, or the picture would contradict the number on the card. planPile is
// pure, so this checks the coverage it reaches, its determinism, and that it
// stays within the item budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPile, pileCoverage } from '../src/screens/scene/litter-sim.js';

const SPRITES = [
  { file: 'a', w: 200, h: 120, fill: 0.6, anchor: [100, 118] },
  { file: 'b', w: 120, h: 200, fill: 0.5, anchor: [60, 196] },
  { file: 'c', w: 160, h: 160, fill: 0.7, anchor: [80, 158] },
];
const GROUND = { w: 1440, top: 400, bottom: 900 };

for (const pct of [0.5, 5, 12, 30]) {
  test(`pile reaches ${pct}% coverage within 10%`, () => {
    const items = planPile(pct, GROUND, SPRITES, 7);
    const got = pileCoverage(items, GROUND);
    assert.ok(Math.abs(got - pct) / pct <= 0.1, `asked ${pct}, got ${got.toFixed(2)}`);
  });
}

test('the same seed gives the same pile, another seed another', () => {
  assert.deepEqual(planPile(5, GROUND, SPRITES, 3), planPile(5, GROUND, SPRITES, 3));
  assert.notDeepEqual(planPile(5, GROUND, SPRITES, 3), planPile(5, GROUND, SPRITES, 4));
});

test('items sit on the ground, farther ones smaller, sorted back to front', () => {
  const items = planPile(8, GROUND, SPRITES, 1);
  for (const it of items) assert.ok(it.y >= GROUND.top && it.y <= GROUND.bottom);
  for (let i = 1; i < items.length; i++) assert.ok(items[i].y >= items[i - 1].y);
  const near = items.filter((i) => i.y > 800), far = items.filter((i) => i.y < 500);
  const avg = (a) => a.reduce((s, i) => s + i.scale, 0) / a.length;
  assert.ok(avg(far) < avg(near));
});

test('zero coverage is an empty pile; the budget caps the count', () => {
  assert.equal(planPile(0, GROUND, SPRITES, 1).length, 0);
  assert.ok(planPile(40, GROUND, SPRITES, 1).length <= 1200);
  assert.ok(Math.abs(pileCoverage(planPile(40, GROUND, SPRITES, 1), GROUND) - 40) / 40 <= 0.1);
});
