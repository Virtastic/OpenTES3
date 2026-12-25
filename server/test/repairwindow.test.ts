// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 221: a smith's repair window held open over SERVICE_MS (120 s) still explains the
// repairs made in it, for as long as the server holds that conversation for the player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropRaiseCauses, noteRepairService, setRepairTalkProbe } from '../src/core/playerstate';
import type { Player } from '../src/core/players';

const SMITH = 'balmora:hodlismod#12';

function player(): Player {
  return { id: 7, name: 'Rep', accountKey: 'acct', lastTalkKey: SMITH } as unknown as Player;
}

test('finding 221: a repair 3 min into a held repair window is explained while the conversation is held', () => {
  const now = 1_000_000_000;
  const talking = new Set<string>([SMITH]);
  setRepairTalkProbe((k, id) => id === 7 && talking.has(k));
  try {
    const p = player();
    noteRepairService(p, now - 180_000);
    p.goldPeak = { n: 500, at: now - 1_000 };
    assert.equal(dropRaiseCauses(p, now).repairs, Infinity, 'the repair made after 3 min in the open window was not explained');
    // the window closed (the conversation released): only the old 120 s grace is left, and it is gone
    talking.clear();
    assert.equal(dropRaiseCauses(p, now).repairs, 0, 'a closed window must not explain a later raise');
    // talking to somebody else now: that smith's window is not open
    talking.add('other#1'); p.lastTalkKey = 'other#1';
    assert.equal(dropRaiseCauses(p, now).repairs, 0, 'another NPC\'s conversation is not the repair window');
  } finally { setRepairTalkProbe(undefined); }
});

test('finding 221: within SERVICE_MS the old rule stands; gold must have gone', () => {
  const now = 2_000_000_000;
  setRepairTalkProbe(() => false);
  try {
    const p = player();
    noteRepairService(p, now - 60_000);
    assert.equal(dropRaiseCauses(p, now).repairs, 0, 'no gold gone, no repair cause');
    p.goldPeak = { n: 500, at: now - 500 };
    assert.equal(dropRaiseCauses(p, now).repairs, Infinity);
  } finally { setRepairTalkProbe(undefined); }
});
