// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 331: an operator cell reset ([cellReset], off by default) rebuilt every container
// row field by field and left out the newer ones. A merchant's levelled restock entries (`levStock`,
// OT3-1608) were dropped for good (they are seeded only on a row's first open, and the row lives on),
// so that merchant never restocked its levelled stock again; and each character's own plant roll
// (`views[c].roll`, OT3-1607) was dropped, so the rolled herbs were judged as DEPOSITS against the
// shared roll: kept through the reset and never regrown again for that character.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore } from '../src/persist/cellstore';
import { tmpDataDir } from './helpers';

const CELL = 'Balmora, Ra\'Virr\'s Trader';
const LEV = [{ l: 'random_misc', n: 2, got: [{ id: 'misc_com_bottle_01', n: 2 }] }];

for (const restock of [true, false]) {
  test(`a cell reset keeps a merchant's levelled restock entries (restockOnReset=${restock})`, async () => {
    const cs = new CellStore(tmpDataDir(), restock);
    await cs.ready();
    const doc = await cs.get(CELL);
    doc.containers['m:1'] = { items: [{ id: 'misc_com_bottle_01', n: 2 }], stateSeq: 3, origin: [{ id: 'misc_com_bottle_01', n: 2 }],
      gold: 10, goldOrigin: 100, levStock: LEV.map((e) => ({ ...e, got: e.got.map((g) => ({ ...g })) })), soldSeen: { 'iron dagger': 1 } };
    const after = await cs.resetCell(CELL);
    assert.deepEqual(after.containers['m:1']?.levStock, LEV, 'the merchant lost its levelled restock entries');
    if (!restock) assert.deepEqual(after.containers['m:1']?.soldSeen, { 'iron dagger': 1 });
  });

  test(`a cell reset keeps each character's plant roll (restockOnReset=${restock})`, async () => {
    const cs = new CellStore(tmpDataDir(), restock);
    await cs.ready();
    const doc = await cs.get(CELL);
    const shared = [{ id: 'ingred_comberry_01', n: 1 }];
    const roll = [{ id: 'ingred_comberry_01', n: 3 }];
    doc.containers['p:1'] = { items: shared.map((i) => ({ ...i })), stateSeq: 2, origin: shared.map((i) => ({ ...i })), organic: true,
      views: { c1: { items: [{ id: 'ingred_comberry_01', n: 2 }, { id: 'gold_001', n: 5 }], stateSeq: 4, atH: 10, roll: roll.map((i) => ({ ...i })) } } };
    const after = await cs.resetCell(CELL);
    const v = after.containers['p:1']?.views?.c1;
    assert.ok(v, 'the character\'s deposit (5 gold) went with the reset');
    assert.deepEqual(v.roll, roll, 'the character\'s own plant roll was dropped');
    // The herbs the character rolled are not deposits: only the gold rides above the roll.
    const herbs = v.items.find((i) => i.id === 'ingred_comberry_01')?.n ?? 0;
    assert.ok(herbs <= 3, `the rolled herbs were carried as deposits (${herbs})`);
    assert.equal(v.items.find((i) => i.id === 'gold_001')?.n, 5);
  });
}
