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

// OT3-1063 finding 099: a plant regrows on the picker's OWN clock. A friend who rested or waited
// 30 days beside it sees it full again (single player's monthly refill); a friend whose clock is
// far ahead of the world's never has another opener's world-clock pass drop their view early.
test('an organic view refills on its owner\'s personal clock, never early for another', () => {
  const plant: any = { items: [{ id: 'ingred_x', n: 3 }], stateSeq: 1, organic: true };
  const world = 100;
  // B has rested 40 days: their view is stamped on their clock.
  const offB = 40 * 24;
  const vb = containerView(plant, 'b', false, true, world + offB);
  vb.items.length = 0;
  const va = containerView(plant, 'a', false, true, world);
  va.items.length = 0;
  // A opens a day later (world clock): B's view is NOT dropped though its stamp is 40 days ahead.
  assert.equal(expireOrganicViews(plant, world + 24, { charId: 'a', nowH: world + 24 }), false);
  assert.ok(plant.views.b);
  // B rests 30 more days (world clock unchanged): B's own open drops B's view only.
  assert.equal(expireOrganicViews(plant, world + 24, { charId: 'b', nowH: world + 24 + offB + ORGANIC_REFILL_HOURS }), true);
  assert.equal(plant.views.b, undefined);
  assert.ok(plant.views.a);
  // Without the personal clock (the old code) B's 30-day rest refilled nothing.
});
