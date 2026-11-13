import { test } from 'node:test';
import assert from 'node:assert/strict';
import { containerView, expireOrganicViews, ORGANIC_REFILL_HOURS } from '../src/core/worldstate.js';

// OT3-380: a picked plant regrows for a character after 30 game days; other containers never.
test('an organic view refills after 30 game days, a plain chest never', () => {
  const plant: any = { items: [{ id: 'ingred_x', n: 3 }], stateSeq: 1, organic: true };
  const v = containerView(plant, 'c1', false, true, 100);
  v.items.length = 0;
  assert.equal(v.atH, 100);
  assert.equal(expireOrganicViews(plant, 100 + ORGANIC_REFILL_HOURS - 1), false);
  assert.equal(containerView(plant, 'c1', false, false).items.length, 0);
  assert.equal(expireOrganicViews(plant, 100 + ORGANIC_REFILL_HOURS), true);
  assert.equal(plant.views, undefined);
  assert.equal(containerView(plant, 'c1', false, false).items.length, 1);

  const chest: any = { items: [{ id: 'a', n: 1 }], stateSeq: 1 };
  const cv = containerView(chest, 'c1', false, true, 100);
  assert.equal(cv.atH, undefined);
  assert.equal(expireOrganicViews(chest, 1e6), false);
});

// OT3-322 (review 2026-11-13): `organic` comes from the opener, so a griefer can flag a chest
// other players store things in. A view holding a deposit is storage and never expires; a
// stash is never organic.
test('a flagged chest never drops a view that holds what the character put there', () => {
  const chest: any = { items: [{ id: 'a', n: 1 }], stateSeq: 1, organic: true };
  const v = containerView(chest, 'victim', false, true, 100);
  v.items.push({ id: 'daedric_helm', n: 1 }); // stored by the victim
  assert.equal(expireOrganicViews(chest, 100 + ORGANIC_REFILL_HOURS * 2), false);
  assert.equal(containerView(chest, 'victim', false, false).items.some((i: { id: string }) => i.id === 'daedric_helm'), true);
  const stash: any = { items: [], stateSeq: 1, organic: true, stash: true };
  const sv = containerView(stash, 'victim', false, true, 100);
  sv.items.push({ id: 'gold_001', n: 5 });
  assert.equal(expireOrganicViews(stash, 1e6), false);
  assert.ok(stash.views.victim);
});
