// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1161 beside 915: a killed server left a pickup of coins open AND a gift of coins owed. The gift goes
// into the pack when the row is read; it must not pass for the coins picked up, or those are in no pack and not on the ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore } from '../src/persist/playerstore';
import { resumeTakes } from '../src/core/opentakes';
import { tmpDataDir } from './helpers';

test('finding 1161: a gift folded in at the login does not settle an open pickup of the same thing', async () => {
  const dir = tmpDataDir(), before = new PlayerStore(dir);
  before.setLiveOwedProvider(() => [{ id: 'gold_001', n: 500 }]);
  before.update('c1', (d) => { d.inventory = [{ id: 'gold_001', n: 40 }]; d.openTakes = [{ c: '0,0', r: 'c:9:1', id: 'gold_025', n: 25, b: 40 }]; }, 'now');
  await before.flushAll();
  const after = new PlayerStore(dir);
  const doc = (await after.get('c1'))!;
  assert.deepEqual(doc.inventory, [{ id: 'gold_001', n: 540 }]);
  let back = 0;
  assert.deepEqual(resumeTakes('c1', doc.openTakes!.map((t) => ({ id: t.id, n: t.n, base: t.b, at: 0, undo: () => { back++; } })), doc.inventory!), ['gold_025']);
  assert.equal(back, 1, 'the coins lie there again');
});
