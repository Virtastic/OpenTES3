// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 917): what a player sold by mistake stays for sale for a whole restock period (24 game hours), also at
// a trader where others sell the same thing every day. The shop remembered only WHICH items players had sold in at the
// last restock, not how many: at the next one everything of that kind went, a sale of a minute ago with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { expireSoldStock, noteSoldTaken } from '../src/core/worldstate';
import { startServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const REF = { __refnum: { index: 97, contentFile: 0 } };
type Row = { id: string; n: number; st?: { soul?: string; n?: number }[] };

test('a sale of a minute ago outlives the restock that clears yesterday\'s; the seller buys it back', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  let op = 0;
  const join = async (name: string, items: Row[] = []) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    c.sendEvent('PlayerInventory', { items });
    await new Promise((r) => setTimeout(r, 100));
    return c;
  };
  const open = async (c: TestClient) => {
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [{ id: 'iron dagger', n: 1 }], gold: 500 });
    return Object.fromEntries(((await c.waitEvent('ContainerState')).value as { items: Row[] }).items.map((i) => [i.id, i.n]));
  };
  const move = async (c: TestClient, o: 'put' | 'take', itemId: string, n: number) => {
    const id = ++op;
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: id, op: o, itemId, n });
    return ((await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean }).ok;
  };
  const a = await join('Yesterday', [{ id: 'steel longsword', n: 3 }]);
  await open(a);
  assert.equal(await move(a, 'put', 'steel longsword', 3), true);
  server.api.world.advanceTime(24);
  const b = await join('Visitor');
  assert.equal((await open(b))['steel longsword'], 3, 'one restock leaves them');
  assert.equal(await move(b, 'take', 'steel longsword', 1), true);
  // The build before this one reads the same rows after a rollback (OPS-RECOVERY 8): it takes `soldSeen` for a list, and
  // threw at every look into such a shop.
  const row = Object.values((await (server.world as unknown as { cells: CellStore }).cells.get('0,0')).containers)[0]!;
  assert.deepEqual([row.soldSeen, row.soldOver], [undefined, { 'steel longsword': 2 }]);

  const c = await join('Mistake', [{ id: 'steel longsword', n: 1 }]);
  server.api.world.advanceTime(23.9);
  await open(c);
  assert.equal(await move(c, 'put', 'steel longsword', 1), true);
  server.api.world.advanceTime(0.2); // minutes later the restock is due, and the seller's own look sets it off
  assert.deepEqual(await open(c), { 'iron dagger': 1, 'steel longsword': 1 }, 'the two of yesterday are gone, theirs is there');
  assert.equal(await move(c, 'take', 'steel longsword', 1), true, 'and is bought back');
});

test('expireSoldStock counts: only what was over at the last restock and has not been bought since', () => {
  const origin = [{ id: 'arrow', n: 10 }];
  const items: Row[] = [{ id: 'arrow', n: 15 }];
  const first = expireSoldStock(items, origin, undefined);
  assert.deepEqual(first, { removed: 0, seen: { arrow: 5 } });
  const cont = { items, stateSeq: 1, origin, soldOver: first.seen };
  items[0]!.n -= 4; noteSoldTaken(cont, 'Arrow'); // four bought: one of the old ones is left
  assert.deepEqual(cont.soldOver, { arrow: 1 });
  items[0]!.n += 6; noteSoldTaken(cont, 'yam');
  assert.deepEqual(expireSoldStock(items, origin, cont.soldOver), { removed: 1, seen: { arrow: 6 } });
  assert.equal(items[0]!.n, 16);
  items[0]!.n = 9; noteSoldTaken(cont, 'arrow');
  assert.equal((cont as { soldOver?: unknown }).soldOver, undefined, 'none left over: nothing to remember');
});

test('a filled gem just sold keeps its soul when an older empty one goes, and an old filled one goes before a new one', () => {
  const gem = 'misc_soulgem_grand', soul = (s: string) => ({ soul: s, n: 1 });
  let items: Row[] = [{ id: gem, n: 2, st: [soul('golden saint')] }];
  expireSoldStock(items as never, [], { [gem]: 1 });
  assert.deepEqual(items.map((i) => [i.n, i.st?.map((s) => s.soul)]), [[1, ['golden saint']]]);
  items = [{ id: gem, n: 2, st: [soul('mudcrab'), soul('golden saint')] }];
  expireSoldStock(items as never, [], { [gem]: 1 });
  assert.deepEqual(items.map((i) => [i.n, i.st?.map((s) => s.soul)]), [[1, ['golden saint']]]);
  items = [{ id: gem, n: 2, st: [soul('mudcrab')] }]; // the shop's own empty one stays, the sold one goes with its soul
  expireSoldStock(items as never, [{ id: gem, n: 1 }], { [gem]: 1 });
  assert.deepEqual(items.map((i) => [i.n, i.st ?? []]), [[1, []]]);
});
