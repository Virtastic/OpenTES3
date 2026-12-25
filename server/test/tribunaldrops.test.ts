// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// TRIBUNAL, TWO FRIENDS, ONE OF THEM GONE AT EVERY STEP (partydrops.ts). Every quest of the expansion that has a plan, from the
// Dark Brotherhood to Almalexia: together, once per step with the friend's page closed over it, and
// with a friend who comes along from the middle on (from every step with OMW_DROPS=all). Then the friend goes on
// alone and must reach the end. Needs the retail files; OMW_TEST_TABLES=<dir> takes tables already built.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, playAll, skip } from './partydrops';

test('Tribunal: a friend who drops at any step can still play every quest to its end', { skip, timeout: 3_600_000 }, async (t) => {
  const table = await openTable(/^tr_/i);
  try {
    const { bad, runs } = await playAll(table);
    t.diagnostic(`${table.plans.length} quests, ${runs} runs`);
    assert.ok(table.plans.length >= 14, `only ${table.plans.length} plans`);
    assert.deepEqual(bad.slice(0, 20), []);
  } finally { await table.world.close(); }
});
