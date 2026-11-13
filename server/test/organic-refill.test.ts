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
