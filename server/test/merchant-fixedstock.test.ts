// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-640: a merchant's FIXED stock (first-seen, not a restocking entry) was sold once for the
// whole world: the first players bought out the starter towns for good. It now returns per item,
// [economy] fixedStockRestockHours game hours after it went short -- only the shortfall, never a
// quest or bound item, never what players sold in.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const REF = { __refnum: { index: 96, contentFile: 0 } };
const sorted = (items: { id: string; n: number }[]) => items.filter((i) => i.n > 0).map((i) => `${i.id}:${i.n}`).sort();

async function shop(t: { after(fn: () => unknown): void }, economy: Record<string, unknown> = {}) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 }, economy } as never });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    return c;
  };
  let op = 0;
  const send = async (c: TestClient, o: string, itemId: string, n: number) => {
    const id = ++op;
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: id, op: o, itemId, n });
    const r = (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `${o} ${itemId}: ${r.reason}`);
  };
  /** What a fresh character sees in the barter window now. */
  const stock = async (name: string) => {
    const c = await join(name);
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [], gold: 500 });
    const st = (await c.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] };
    return { c, items: sorted(st.items) };
  };
  return { server, join, send, stock };
}

// 'sunder' is a notable (bound) item and 'dwemer puzzle box' a quest item in the built-in table.
const FIRST_SEEN = [{ id: 'iron dagger', n: 1 }, { id: 'chitin cuirass', n: 2 }, { id: 'potion_cure', n: 3 },
  { id: 'sunder', n: 1 }, { id: 'dwemer puzzle box', n: 1 }];

test('OT3-640: a bought-out merchant has its fixed stock back for a later character after 72 game hours; uniques and sold-in items never return', async (t) => {
  const { server, join, send, stock } = await shop(t);
  const a = await join('Buyer');
  a.sendEvent('PlayerInventory', { items: [{ id: 'ash_yam', n: 1 }] });
  await new Promise((r) => setTimeout(r, 100));
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 500, contents: FIRST_SEEN, restocking: ['potion_cure'] });
  await a.waitEvent('ContainerState');
  await send(a, 'take', 'iron dagger', 1); // the only one
  await send(a, 'take', 'chitin cuirass', 1); // one of two
  await send(a, 'take', 'potion_cure', 3); // a restocking entry: the 24h rule's
  await send(a, 'take', 'sunder', 1); // a unique: sold once for the world
  await send(a, 'put', 'ash_yam', 1); // sold in

  server.api.world.advanceTime(24);
  assert.deepEqual((await stock('Day1')).items, ['ash_yam:1', 'chitin cuirass:1', 'dwemer puzzle box:1', 'potion_cure:3'],
    'a game day later only the restocking entry is back');
  server.api.world.advanceTime(47);
  assert.deepEqual((await stock('Hour71')).items, ['chitin cuirass:1', 'dwemer puzzle box:1', 'potion_cure:3'],
    'an hour short of three game days the fixed stock is still out');
  server.api.world.advanceTime(1);
  const late = await stock('Newcomer');
  assert.deepEqual(late.items, ['chitin cuirass:2', 'dwemer puzzle box:1', 'iron dagger:1', 'potion_cure:3'],
    'three game days after the sale the dagger and the second cuirass are back; the unique and the sold-in yam are not');
  await send(late.c, 'take', 'iron dagger', 1); // the newcomer can buy the same starting stock
  assert.deepEqual((await stock('Next')).items, ['chitin cuirass:2', 'dwemer puzzle box:1', 'potion_cure:3'],
    'and it is sold again, on a fresh timer');
});

test('OT3-640: an item sold back before its timer runs out is not doubled', async (t) => {
  const { server, join, send, stock } = await shop(t);
  const a = await join('Buyer');
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 500, contents: FIRST_SEEN, restocking: ['potion_cure'] });
  await a.waitEvent('ContainerState');
  await send(a, 'take', 'iron dagger', 1);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 100));
  server.api.world.advanceTime(10);
  await send(a, 'put', 'iron dagger', 1); // sold back: the shortfall is covered
  server.api.world.advanceTime(100);
  assert.deepEqual((await stock('Later')).items, ['chitin cuirass:2', 'dwemer puzzle box:1', 'iron dagger:1', 'potion_cure:3', 'sunder:1'],
    'one dagger, as first seen: nothing was minted on top of the one sold back');
});

test('OT3-640: fixedStockRestockHours = 0 keeps the old rule (sold once for the world)', async (t) => {
  const { server, join, send, stock } = await shop(t, { fixedStockRestockHours: 0 });
  const a = await join('Buyer');
  a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 500, contents: FIRST_SEEN, restocking: ['potion_cure'] });
  await a.waitEvent('ContainerState');
  await send(a, 'take', 'iron dagger', 1);
  server.api.world.advanceTime(24 * 30);
  assert.deepEqual((await stock('Later')).items, ['chitin cuirass:2', 'dwemer puzzle box:1', 'potion_cure:3', 'sunder:1']);
});

test('finding 1489: bought by somebody who has rested a lot, it is back as soon as any other sale: the shelf is on the world\'s clock', async (t) => {
  for (const rested of [30, 720]) {
    const { server, join, send, stock } = await shop(t);
    const a = await join('Rested');
    a.sendEvent('WorldTimeRequest', { advanceHours: rested, reason: 'rest', slept: rested });
    await a.waitEvent('TimeOffset');
    a.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', gold: 500, contents: FIRST_SEEN, restocking: ['potion_cure'] });
    await a.waitEvent('ContainerState');
    await send(a, 'take', 'iron dagger', 1);
    server.api.world.advanceTime(71);
    assert.equal((await stock('Hour71')).items.includes('iron dagger:1'), false, 'an hour short of three days it is still out');
    server.api.world.advanceTime(1);
    assert.equal((await stock('Hour72')).items.includes('iron dagger:1'), true, `after three days it is back (rested ${rested} h)`);
  }
});
