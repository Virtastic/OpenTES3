// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-641: open-world hostiles came back after a fixed 72 game hours whatever the population, so
// a crowd hunted a starter cave empty for hours. An ordinary content actor's death is now
// forgotten sooner the more characters use the cell ([respawn], core/respawnpace.ts). The pure
// rule and its config keys; respawnpace-wired.test.ts runs it through a server.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CellTraffic, CORPSE_RESPAWN_HOURS, DEFAULT_RESPAWN_RULES, cellsAround, respawnDelayHours } from '../src/core/respawnpace';
import { loadConfig } from '../src/config';
import { tmpDataDir } from './helpers';

test('respawnDelayHours: 72 h for one character, a straight line down to busyHours at busyVisitors, bounded', () => {
  const r = DEFAULT_RESPAWN_RULES;
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 200].map((v) => respawnDelayHours(r, v)), [72, 72, 60, 48, 36, 24, 12, 12, 12]);
  assert.equal(respawnDelayHours({ ...r, busyHours: 72 }, 50), CORPSE_RESPAWN_HOURS, '72 = vanilla everywhere');
  assert.equal(respawnDelayHours({ ...r, busyHours: 500 }, 50), 72, 'never over the vanilla delay');
  assert.equal(respawnDelayHours({ ...r, busyHours: 0 }, 50), 1, 'never under an hour');
  assert.equal(respawnDelayHours({ ...r, busyVisitors: 1 }, 2), 12, 'a threshold under two is two');
});

test('CellTraffic: distinct characters within the window; an exterior counts its 3x3; bounded', () => {
  const t = new CellTraffic(4, 3);
  t.note('0,0', 'a', 0);
  t.note('0,0', 'a', 5); // the same character again: still one
  t.note('1,1', 'b', 6); // a neighbour
  t.note('2,0', 'c', 6); // two cells away
  t.note('seyda neen, arrille\'s tradehouse', 'd', 6);
  assert.equal(t.visitors('0,0', 10, 24), 2, 'a and the neighbour\'s b');
  assert.equal(t.visitors('1,0', 10, 24), 3, 'all three exteriors touch 1,0');
  assert.equal(t.visitors('seyda neen, arrille\'s tradehouse', 10, 24), 1, 'an interior is itself only');
  assert.equal(t.visitors('0,0', 30, 24), 1, 'a (entered at 5) aged out; b (6) is on the edge');
  assert.equal(t.visitors('0,0', 31, 24), 0);
  assert.deepEqual(cellsAround('balmora, guild of mages'), ['balmora, guild of mages']);
  assert.equal(cellsAround('-2,-9').length, 9);
  // Caps: the oldest entry of a cell, then the least recently entered cell, go.
  for (const c of ['p', 'q', 'r', 's']) t.note('9,9', c, 100);
  assert.equal(t.visitors('9,9', 100, 24), 3);
  for (let i = 0; i < 10; i++) t.note(`cave ${i}`, 'x', 100);
  assert.ok(t.size <= 4);
});

test('[respawn] keys: defaults, and bounds refused at load', () => {
  const dir = tmpDataDir();
  assert.deepEqual(loadConfig(dir).respawn, { busyHours: 12, busyVisitors: 6, windowHours: 24, killerHoldHours: 24 });
  assert.equal(loadConfig(dir, { respawn: { busyHours: 72 } }).respawn.busyHours, 72);
  for (const bad of [{ busyHours: 0 }, { busyHours: 73 }, { busyVisitors: 1 }, { windowHours: 0 }, { killerHoldHours: -1 }, { killerHoldHours: 100 }]) {
    assert.throws(() => loadConfig(dir, { respawn: bad }), /\[respawn\]/, JSON.stringify(bad));
  }
});
