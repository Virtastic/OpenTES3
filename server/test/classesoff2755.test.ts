// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2755: the walks of partydrops.ts play with [sharing] scriptClasses on, as the game ships. THE SMALL SAMPLE WITH IT OFF, the way
// back if the release needs one: the quests whose steps lean most on scripts and on people a script brings, one or two of each part of the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, playAll, skip } from './partydrops';

const SAMPLE = /^(co_10|bm_wolfgiver|bm_ceremony2|tr_mazedband|tr_bamz|b5_redoranhort|hh_twinlamps3|il_rescueragash|ms_whiteguar)$/i;

test('with script classes off, a friend who drops at any step can still play these to their end', { skip, timeout: 3_600_000 }, async (t) => {
  const table = await openTable(SAMPLE, false);
  try {
    const { bad, runs } = await playAll(table);
    t.diagnostic(`${table.plans.map((p) => p.id).join(' ')}: ${runs} runs`);
    assert.ok(table.plans.length >= 7, `only ${table.plans.length} plans`);
    assert.deepEqual(bad.slice(0, 20), []);
  } finally { await table.world.close(); }
});
