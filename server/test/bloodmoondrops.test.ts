// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// BLOODMOON AND RAVEN ROCK, TWO FRIENDS, ONE OF THEM GONE AT EVERY STEP (partydrops.ts, as tribunaldrops.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ContentTable } from '../src/core/content-table';
import { openTable, playAll, skip } from './partydrops';

test('Bloodmoon: a friend who drops at any step can still play every quest to its end', { skip, timeout: 3_600_000 }, async (t) => {
  const table = await openTable(/^(bm_|co_)/i);
  try {
    const { bad, runs } = await playAll(table);
    t.diagnostic(`${table.plans.length} quests, ${runs} runs`);
    assert.ok(table.plans.length >= 66, `only ${table.plans.length} plans`);
    assert.deepEqual(bad.slice(0, 20), []);

    // The walk can fail: with every death shared (before finding 1180), Hroldar is gone for a friend who never heard him.
    const spared = ContentTable.prototype.storyGoesOnWith;
    ContentTable.prototype.storyGoesOnWith = () => false;
    try {
      const co9a = table.plans.find((p) => p.id.toLowerCase() === 'co_9a')!;
      assert.match((await table.run(co9a, 1)).join(), /stands at 10 and cannot play talk 20 \(hroldar/);
    } finally { ContentTable.prototype.storyGoesOnWith = spared; }
  } finally { await table.world.close(); }
});
