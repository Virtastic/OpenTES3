// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-126: a merchant's STOCK restocks on the 24h rule, not just its purse -- but only the
// entries the record marks as restocking (negative count; the client reports them at first
// open), and only the shortfall, so nothing a player sold in or a unique is ever duplicated.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore } from '../src/persist/cellstore';
import { expireSoldStock, noteStockShort, restockFixedStock, restockStock } from '../src/core/worldstate';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('restockStock tops up only the shortfall and never trims a surplus', () => {
  const items = [{ id: 'Potion_Cure', n: 1 }, { id: 'arrow', n: 50 }, { id: 'creeper_unique', n: 0 }];
  const added = restockStock(items, [{ id: 'potion_cure', n: 5 }, { id: 'arrow', n: 20 }, { id: 'bread', n: 2 }]);
  assert.equal(added, 4 + 2);
  assert.deepEqual(items, [{ id: 'Potion_Cure', n: 5 }, { id: 'arrow', n: 50 }, { id: 'creeper_unique', n: 0 }, { id: 'bread', n: 2 }]);
  assert.equal(restockStock(items, [{ id: 'potion_cure', n: 5 }, { id: 'bread', n: 2 }]), 0, 'a second pass is a no-op');
});

const sorted = (items: { id: string; n: number }[]) => items.filter((i) => i.n > 0).map((i) => `${i.id}:${i.n}`).sort();

test('a merchant restocks its restocking entries after 24 game hours; uniques and sold-in items do not change', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 95, contentFile: 0 } };
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Trader');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  // Economy fix 6: a put into a merchant's shared stock needs the item in the server's pack copy.
  a.sendEvent('PlayerInventory', { items: [{ id: 'arrow', n: 5 }, { id: 'ash_yam', n: 1 }] });
  await new Promise((r) => setTimeout(r, 100));
  a.sendEvent('ContainerOpen', {
    ref: REF, cellKey: '0,0', gold: 500,
    contents: [{ id: 'potion_cure', n: 3 }, { id: 'creeper_unique', n: 1 }, { id: 'arrow', n: 10 }, { id: 'dwemer puzzle box', n: 1 }],
    // the client's claim: an id it was not seen holding, and a quest item, must never restock
    restocking: ['potion_cure', 'arrow', 'daedric_crescent', 'dwemer puzzle box'],
  });
  await a.waitEvent('ContainerState');
  let op = 0;
  const send = async (o: string, itemId: string, n: number) => {
    const id = ++op;
    a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: id, op: o, itemId, n });
    const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean };
    assert.equal(r.ok, true, `${o} ${itemId}`);
  };
  await send('take', 'potion_cure', 3); // bought out
  await send('take', 'creeper_unique', 1); // a one-off
  await send('put', 'arrow', 5); // sold in: 15, over the restock count
  await send('take', 'dwemer puzzle box', 1);
  await send('put', 'ash_yam', 1);

  server.api.world.advanceTime(24);
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Customer');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  b.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
  const state = (await b.waitEvent('ContainerState')).value as { gold?: number; items: { id: string; n: number }[] };
  assert.deepEqual(sorted(state.items), ['arrow:15', 'ash_yam:1', 'dwemer puzzle box:1', 'potion_cure:3'],
    'potions back to 3; the unique stays bought; the arrow surplus is not trimmed or doubled; the quest item never depleted');
  assert.equal(state.gold, 500);

  // A second visit inside the same 24h restocks nothing more.
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Second');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
  const again = (await c.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
  assert.deepEqual(sorted(again.items), sorted(state.items));

  // OT3-367: a restock later the sold-in surplus is still there, so it expires: the arrows go
  // back to the first-seen 10, the ash yam the merchant never held goes.
  server.api.world.advanceTime(24);
  const d = await TestClient.connect(server.port);
  await d.joinAsNew('Third');
  await d.waitEvent('PlayerList');
  d.sendCellChange('0,0', 0, 0, 0);
  d.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
  const later = (await d.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
  assert.deepEqual(sorted(later.items), ['arrow:10', 'dwemer puzzle box:1', 'potion_cure:3']);
  a.close(); b.close(); c.close(); d.close();
});

test('expireSoldStock trims only a surplus seen at two restocks in a row, never a quest item', () => {
  const origin = [{ id: 'arrow', n: 10 }, { id: 'potion_cure', n: 3 }];
  const items = [{ id: 'arrow', n: 10 }, { id: 'potion_cure', n: 1 }, { id: 'Ash_Yam', n: 2 }, { id: 'arrow', n: 5 }, { id: 'quest_ring', n: 1 }];
  const quest = (k: string) => k === 'quest_ring';
  const first = expireSoldStock(items, origin, undefined, quest);
  assert.equal(first.removed, 0, 'a fresh sale stays buyable back for a restock period');
  assert.deepEqual(first.seen, { arrow: 5, ash_yam: 2 });
  const second = expireSoldStock(items, origin, { arrow: 5 }, quest);
  assert.equal(second.removed, 5);
  assert.deepEqual(second.seen, { ash_yam: 2 }, 'the yam was new at this restock: it waits one more');
  assert.deepEqual(items, [{ id: 'arrow', n: 10 }, { id: 'potion_cure', n: 1 }, { id: 'Ash_Yam', n: 2 }, { id: 'quest_ring', n: 1 }]);
  assert.equal(expireSoldStock(items, origin, second.seen, quest).removed, 2);
  assert.deepEqual(items, [{ id: 'arrow', n: 10 }, { id: 'potion_cure', n: 1 }, { id: 'quest_ring', n: 1 }]);
});

test('without a restocking list (old client) only the purse restocks', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const REF = { __refnum: { index: 96, contentFile: 0 } };
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Trader');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 100, contents: [{ id: 'potion_cure', n: 2 }] });
  await a.waitEvent('ContainerState');
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: 1, op: 'take', itemId: 'potion_cure', n: 2 });
  await a.waitEvent('ContainerOpResult');
  server.api.world.advanceTime(24);
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Customer');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  b.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 100 });
  const state = (await b.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
  assert.deepEqual(sorted(state.items), []);
  a.close(); b.close();
});

test('a cell reset keeps the restock list and the deposits of a merchant', async () => {
  const cells = new CellStore(tmpDataDir());
  const doc = await cells.get('Balmora, Shop');
  doc.containers['c:7:0'] = {
    items: [{ id: 'potion_cure', n: 0 }, { id: 'ash_yam', n: 2 }], stateSeq: 3,
    origin: [{ id: 'potion_cure', n: 3 }], gold: 10, goldOrigin: 500, goldRestockAt: 100,
    restock: [{ id: 'potion_cure', n: 3 }],
  };
  cells.markDirty('Balmora, Shop');
  const cont = (await cells.resetCell('Balmora, Shop')).containers['c:7:0']!;
  assert.deepEqual(cont.items, [{ id: 'potion_cure', n: 3 }, { id: 'ash_yam', n: 2 }]);
  assert.deepEqual(cont.restock, [{ id: 'potion_cure', n: 3 }]);
  assert.equal(cont.gold, 500);
  await cells.close();

  const carry = new CellStore(tmpDataDir(), false);
  (await carry.get('x')).containers['c:1:0'] = { items: [], stateSeq: 1, restock: [{ id: 'arrow', n: 9 }] };
  carry.markDirty('x');
  assert.deepEqual((await carry.resetCell('x')).containers['c:1:0']!.restock, [{ id: 'arrow', n: 9 }]);
  await carry.close();
});

// OT3-640: the fixed (non-restocking) first-seen stock returns per item, on its own timer.
test('restockFixedStock: per-item timers from the sale, only the shortfall, never a restocking / never-listed / sold-in id', () => {
  const never = (id: string) => id === 'sunder';
  const cont = { stateSeq: 2, gold: 100, goldOrigin: 100,
    origin: [{ id: 'Iron Dagger', n: 1 }, { id: 'chitin cuirass', n: 2 }, { id: 'potion_cure', n: 3 }, { id: 'sunder', n: 1 }],
    restock: [{ id: 'potion_cure', n: 3 }],
    items: [{ id: 'chitin cuirass', n: 1 }, { id: 'ash_yam', n: 4 }] };
  // The sale stamps what just went short; a restocking entry, a never id and a sold-in id are not stamped.
  assert.equal(noteStockShort(cont, 'iron dagger', 10, never), true);
  assert.equal(noteStockShort(cont, 'iron dagger', 11, never), false, 'the first stamp stands');
  assert.equal(noteStockShort(cont, 'potion_cure', 10, never), false);
  assert.equal(noteStockShort(cont, 'sunder', 10, never), false);
  assert.equal(noteStockShort(cont, 'ash_yam', 10, never), false);
  assert.deepEqual((cont as { fixedOutAt?: unknown }).fixedOutAt, { 'iron dagger': 10 });

  // A shortfall with no stamp (a doc from before the rule) starts its timer when first seen.
  assert.deepEqual(restockFixedStock(cont, 20, 72, never), { added: 0, changed: true });
  assert.deepEqual((cont as { fixedOutAt?: unknown }).fixedOutAt, { 'iron dagger': 10, 'chitin cuirass': 20 });
  assert.deepEqual(restockFixedStock(cont, 81, 72, never), { added: 0, changed: false }, 'an hour short: nothing');

  // The dagger's timer is up; the cuirass's is not.
  assert.deepEqual(restockFixedStock(cont, 82, 72, never), { added: 1, changed: true });
  assert.deepEqual(cont.items, [{ id: 'chitin cuirass', n: 1 }, { id: 'ash_yam', n: 4 }, { id: 'Iron Dagger', n: 1 }]);
  assert.deepEqual(restockFixedStock(cont, 92, 72, never), { added: 1, changed: true });
  assert.deepEqual(cont.items[0], { id: 'chitin cuirass', n: 2 });
  assert.equal((cont as { fixedOutAt?: unknown }).fixedOutAt, undefined, 'no timers left');
  assert.deepEqual(restockFixedStock(cont, 500, 72, never), { added: 0, changed: false }, 'full again: a later pass adds nothing');
  assert.equal(cont.items.some((i) => i.id === 'sunder' || i.id === 'potion_cure'), false, 'the unique and the 24h entry are not this rule\'s');

  // A stamp ahead of the clock (the calendar was set back) restarts; 0 hours = the rule is off.
  cont.items[0]!.n = 0;
  (cont as { fixedOutAt?: Record<string, number> }).fixedOutAt = { 'chitin cuirass': 900 };
  assert.deepEqual(restockFixedStock(cont, 600, 72, never), { added: 0, changed: true });
  assert.deepEqual((cont as { fixedOutAt?: unknown }).fixedOutAt, { 'chitin cuirass': 600 });
  assert.deepEqual(restockFixedStock(cont, 9000, 0, never), { added: 0, changed: false });
});
