// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Economy fixes 2 and 6: a container put takes its item off the server's copy of the pack at
// the request (wire order), an offered stack cannot leave the pack while its trade is open,
// a put arriving after the trade swapped it away is refused, and a put into a merchant's
// shared stock of an item the pack does not hold is refused. Every interleaving of one put
// (or drop) with one trade of the same stack.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const CHEST = { __refnum: { index: 301, contentFile: 0 } };
const SHOP = { __refnum: { index: 302, contentFile: 0 } };

async function setup(t: test.TestContext, economy: Record<string, unknown> = {}) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, probationHours: 0 }, economy } });
  t.after(() => server.close());
  const mk = async (name: string) => {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 100 }, { id: 'silver_sword', n: 1 }, { id: 'arrow', n: 10 }] });
    return c;
  };
  const a = await mk('Ana'), b = await mk('Ben');
  t.after(() => { a.close(); b.close(); });
  await new Promise((r) => setTimeout(r, 150));
  // A's private chest and a merchant (gold makes it a shared row).
  a.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [] });
  await a.waitEvent('ContainerState');
  a.sendEvent('ContainerOpen', { ref: SHOP, cellKey: '0,0', contents: [], gold: 300 });
  await a.waitEvent('ContainerState');
  return { server, a, b };
}

let opSeq = 0;
function put(c: TestClient, ref: unknown, itemId: string, n = 1): number {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: ref as never, cellKey: '0,0', opId, op: 'put', itemId, n });
  return opId;
}
async function result(c: TestClient, opId: number): Promise<{ ok: boolean; reason?: string }> {
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}
async function open(a: TestClient, b: TestClient): Promise<void> {
  a.sendEvent('TradeRequest', { name: 'Ben' });
  await b.waitEvent('TradeAsk');
  b.sendEvent('TradeAccept', { name: 'Ana' });
  await a.waitEvent('TradeState');
}
function offer(c: TestClient, items: { id: string; n: number }[]): void {
  c.sendEvent('TradeOffer', { payload: JSON.stringify(items) });
}
async function acceptBoth(a: TestClient, b: TestClient): Promise<void> {
  const st = (v: unknown) => v as { myStage: number; theirStage: number };
  a.sendEvent('TradeConfirm', {});
  await a.waitEvent('TradeState', (v) => st(v).myStage === 1);
  b.sendEvent('TradeConfirm', {});
  await a.waitEvent('TradeState', (v) => st(v).theirStage === 1);
  a.sendEvent('TradeConfirm', {});
  await b.waitEvent('TradeState', (v) => st(v).theirStage === 2);
  b.sendEvent('TradeConfirm', {});
}
async function ended(c: TestClient): Promise<{ ok: boolean; why?: string }> {
  return (await c.waitEvent('TradeEnd')).value as { ok: boolean; why?: string };
}

test('put first, then offer: the pack no longer lists it, so the offer is refused', async (t) => {
  const { a, b } = await setup(t);
  assert.equal((await result(a, put(a, CHEST, 'silver_sword'))).ok, true);
  await open(a, b);
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  const e = await ended(a);
  srcMatch(String(e.why), /not_held:silver_sword/);
});

test('put sent right before the offer, on the same wire: refused offer, never a copy for both', async (t) => {
  const { a, b } = await setup(t);
  await open(a, b);
  const id = put(a, CHEST, 'silver_sword'); // not awaited: the trade lane runs before the cell lane
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  srcMatch(String((await ended(a)).why), /not_held/);
  assert.equal((await result(a, id)).ok, true, 'the put itself lands');
});

test('offer first, then a put of the offered stack: refused while the trade is open; the trade completes', async (t) => {
  const { a, b } = await setup(t);
  await open(a, b);
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  await a.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 1);
  const r = await result(a, put(a, CHEST, 'silver_sword'));
  assert.deepEqual([r.ok, r.reason], [false, 'trade_locked']);
  // An unrelated stack still moves.
  assert.equal((await result(a, put(a, CHEST, 'arrow', 3))).ok, true);
  await acceptBoth(a, b);
  const apply = (await b.waitEvent('TradeApply')).value as { add: { id: string; n: number }[] };
  assert.deepEqual(apply.add, [{ id: 'silver_sword', n: 1 }]);
});

test('a drop of the offered stack is refused while the trade is open', async (t) => {
  const { a, b } = await setup(t);
  await open(a, b);
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  await a.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 1);
  a.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: 'silver_sword', count: 1, cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, fromInventory: true });
  const r = (await a.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId: number }).tempId === 7)).value as { ok: boolean; reason: string };
  assert.deepEqual([r.ok, r.reason], [false, 'trade_locked']);
});

test('a put arriving after the trade swapped the stack away is refused (the chest/trade dupe)', async (t) => {
  const { a, b } = await setup(t);
  await open(a, b);
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  await a.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 1);
  await acceptBoth(a, b);
  await a.waitEvent('TradeApply');
  // A's engine put the sword into its own chest before it applied the trade.
  const r = await result(a, put(a, CHEST, 'silver_sword'));
  assert.deepEqual([r.ok, r.reason], [false, 'unowned']);
});

test('a refused put gives the item back to the server\'s copy of the pack', async (t) => {
  const { a, b } = await setup(t);
  const NEVER = { __refnum: { index: 399, contentFile: 0 } }; // never opened: no state
  const r = await result(a, put(a, NEVER, 'silver_sword'));
  assert.deepEqual([r.ok, r.reason], [false, 'nostate']);
  await open(a, b);
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  await a.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 1);
  await acceptBoth(a, b);
  assert.equal((await ended(a)).ok, true, 'the sword is still the player\'s to trade');
});

test('a sale of an item the pack does not hold is refused by the shared merchant, not by a private chest', async (t) => {
  const { a } = await setup(t);
  const r = await result(a, put(a, SHOP, 'daedric_cuirass'));
  assert.deepEqual([r.ok, r.reason], [false, 'unowned'], 'no minting into the shared stock');
  assert.equal((await result(a, put(a, SHOP, 'arrow', 2))).ok, true, 'an honest sale lands');
  assert.equal((await result(a, put(a, CHEST, 'glass_dagger'))).ok, true, 'a private chest only counts it');
});

test('refuseUnownedPuts = false only counts the merchant mint', async (t) => {
  const { a } = await setup(t, { refuseUnownedPuts: false });
  assert.equal((await result(a, put(a, SHOP, 'daedric_cuirass'))).ok, true);
});

test('OT3-1102: an account on probation is not contained: it can hand items over in a trade', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, probationHours: 24 } } });
  t.after(() => server.close());
  const mk = async (name: string) => {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    c.sendEvent('PlayerInventory', { items: [{ id: 'silver_sword', n: 1 }] });
    return c;
  };
  const a = await mk('Ana'), b = await mk('Ben');
  t.after(() => { a.close(); b.close(); });
  await new Promise((r) => setTimeout(r, 150));
  await open(a, b);
  offer(a, [{ id: 'silver_sword', n: 1 }]);
  // Economy fix 5 used to end this trade as 'contained' (probation contained the account).
  await a.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 1);
});

test('containTrade = false lets a contained account trade', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, probationHours: 24 }, economy: { containTrade: false } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Ana');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  const d = await TestClient.connect(server.port);
  await d.joinAsNew('Ben');
  await d.waitEvent('PlayerList');
  d.sendCellChange('0,0', 0, 0, 0);
  t.after(() => { c.close(); d.close(); });
  await c.waitEvent('PlayerCellChange'); await d.waitEvent('PlayerCellChange');
  c.sendEvent('PlayerInventory', { items: [{ id: 'silver_sword', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  await open(c, d);
  offer(c, [{ id: 'silver_sword', n: 1 }]);
  await c.waitEvent('TradeState', (v) => (v as { mine: unknown[] }).mine.length === 1);
});

// Integration (OT3-278, economy x durability): a landed put is taken off the server's pack copy
// ONCE. prePut debits it at the request; the durability journal's valueMoved used to debit it
// again when the op landed, so the rest of the stack read as not held and a later honest sale
// of it into merchant stock was refused as unowned.
test('a landed put debits the pack once: the rest of the stack can still be sold', async (t) => {
  const { a } = await setup(t);
  assert.equal((await result(a, put(a, CHEST, 'arrow', 6))).ok, true);
  const r = await result(a, put(a, SHOP, 'arrow', 4));
  assert.equal(r.ok, true, `the 4 arrows left were refused: ${r.reason}`);
});

// OT3-367: a bound item (quest item, artifact) may be stored in a character's OWN copy of a
// chest -- nobody else sees it -- but never in a shared row (a merchant's stock).
test('a bound item goes into the own chest copy, never into merchant stock', async (t) => {
  const { server, a } = await setup(t);
  const { Binding } = await import('../src/core/binding');
  server.world.setBinding(new Binding(new Set(), new Set(['silver_sword'])), () => []);
  const shop = await result(a, put(a, SHOP, 'silver_sword'));
  assert.equal(shop.ok, false);
  assert.equal(shop.reason, 'bound');
  assert.equal((await result(a, put(a, CHEST, 'silver_sword'))).ok, true);
});

// OT3-591 (s161 on 34ad269c, twice): A is handed an iron_cuirass by no server-seen source (the
// harness give:, logged item.unexplained_increase, observe only), opens a 0-gold merchant's
// trade window, waits past the old 15 s chest watch, then sells it. The sale takes the cuirass
// off the pack, and the 2 s PlayerInventory that says so (a raw send) lands before the stock
// watch's put (an outbox one-shot on the cell lane): the doc already read 0, so refuseUnownedPuts
// (enforce) refused the sale as unowned (held 0), the client rolled it back, and A's stock mirror
// never listed the cuirass. The declaration's departure now funds the put, once.
test('s161: a sale whose own declaration lands first is not refused as unowned by the merchant', async (t) => {
  const { a } = await setup(t);
  const PURSELESS = { __refnum: { index: 303, contentFile: 0 } }; // Seyda Neen villager: barter gold 0
  const base = [{ id: 'gold_001', n: 100 }, { id: 'silver_sword', n: 1 }, { id: 'arrow', n: 10 }];
  // The give: lands in a declaration with no credit behind it (observe only: it is stored).
  a.sendEvent('PlayerInventory', { items: [...base, { id: 'iron_cuirass', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  a.sendEvent('ContainerOpen', { ref: PURSELESS, cellKey: '0,0', contents: [{ id: 'iron_dagger', n: 1 }], gold: 0 });
  await a.waitEvent('ContainerState', (v) => (v as { gold?: number }).gold === 0);
  // The sale: the declaration without the cuirass overtakes the put.
  a.sendEvent('PlayerInventory', { items: base });
  await new Promise((r) => setTimeout(r, 150));
  const r = await result(a, put(a, PURSELESS, 'iron_cuirass'));
  assert.equal(r.ok, true, `the honest sale behind its own declaration was refused: ${r.reason}`);
  // One departure funds one sale: a second cuirass out of nowhere is still a mint.
  const again = await result(a, put(a, PURSELESS, 'iron_cuirass'));
  assert.deepEqual([again.ok, again.reason], [false, 'unowned'], 'one departure funded two sales');
  // The doc was not debited a second time: the rest of the declared pack still sells.
  assert.equal((await result(a, put(a, PURSELESS, 'arrow', 10))).ok, true, 'the declared arrows were debited by the cuirass sale');
});
