// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Economy fix 1: a merchant purse op (ContainerOpRequest op=gold) is a client-stated delta. It
// is accepted only from the merchant's talker, a fall only as the other half of that player's
// own BarterDone, at a bounded rate; and with [economy] merchantPurse = character each
// character trades against its own purse view, refilled on its own clock.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { DatabaseSync } from 'node:sqlite';
import { itemSources } from '../src/core/itemsource';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';
import { join } from 'node:path';

const REF = { __refnum: { index: 191, contentFile: 0 } };

async function boot(t: test.TestContext, economy: Record<string, unknown> = {}, dataDir = tmpDataDir()) {
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 }, economy } });
  t.after(() => server.close());
  return server;
}

async function joined(port: number, name: string): Promise<TestClient> {
  const c = await TestClient.connect(port);
  await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  return c;
}

async function open(c: TestClient): Promise<number | undefined> {
  c.inbox.events.length = 0;
  c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [{ id: 'iron_dagger', n: 1 }], gold: 500 });
  return ((await c.waitEvent('ContainerState')).value as { gold?: number }).gold;
}

let opSeq = 0;
async function goldOp(c: TestClient, goldDelta: number, fee?: true): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'gold', goldDelta, ...(fee ? { fee } : {}) });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
}

async function talk(c: TestClient): Promise<void> {
  c.sendEvent('DialogueLock', { ref: REF, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
}

const barter = (c: TestClient, gold: number) =>
  c.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [], gave: [{ id: 'iron_dagger', n: 1 }], gold });

test('a purse op from a player not talking to the merchant is refused and moves nothing', async (t) => {
  const server = await boot(t, { merchantPurse: 'shared' });
  const a = await joined(server.port, 'Alice');
  t.after(() => a.close());
  assert.equal(await open(a), 500);
  barter(a, 500);
  const r = await goldOp(a, -500);
  assert.deepEqual([r.ok, r.reason], [false, 'refused'], 'no conversation: refused');
  assert.equal(await open(a), 500, 'the purse is untouched');
});

test('a fall needs a BarterDone for that merchant and is bounded by the player\'s own gain', async (t) => {
  const server = await boot(t, { merchantPurse: 'shared' });
  const a = await joined(server.port, 'Alice');
  t.after(() => a.close());
  await open(a);
  await talk(a);
  assert.equal((await goldOp(a, -100)).ok, false, 'no barter reported: no fall');
  barter(a, 50);
  assert.equal((await goldOp(a, -100)).ok, false, 'the merchant cannot lose more than the player gained');
  assert.equal(await open(a), 500);
  barter(a, 120);
  assert.equal((await goldOp(a, -120)).ok, true, 'an honest sale lands');
  assert.equal((await goldOp(a, -120)).ok, false, 'the BarterDone pairs with one op only');
  assert.equal(await open(a), 380);
  // A purchase: the player paid 40, the purse rises by at most that.
  barter(a, -40);
  assert.equal((await goldOp(a, 400)).ok, false, 'a rise past what the player paid is refused');
  barter(a, -40);
  assert.equal((await goldOp(a, 40)).ok, true);
  // A service fee (training, travel) has no BarterDone: a rise is accepted.
  assert.equal((await goldOp(a, 25)).ok, true);
  assert.equal(await open(a), 445);
});

test('purse ops are rate-limited per player', async (t) => {
  const server = await boot(t, { merchantPurse: 'shared' });
  const a = await joined(server.port, 'Alice');
  t.after(() => a.close());
  await open(a);
  await talk(a);
  let refused = 0;
  for (let i = 0; i < 35; i++) if (!(await goldOp(a, 1)).ok) refused++;
  assert.equal(refused, 5, '30 a minute pass, the rest are refused');
});

test('observe mode applies an unchecked op and only counts it', async (t) => {
  const server = await boot(t, { merchantPurse: 'shared', merchantGoldCheck: 'observe' });
  const a = await joined(server.port, 'Alice');
  t.after(() => a.close());
  await open(a);
  assert.equal((await goldOp(a, -300)).ok, true);
  assert.equal(await open(a), 200);
});

test('per-character purses: one player\'s sales do not drain the merchant for another; a rest refills one\'s own', async (t) => {
  const server = await boot(t); // merchantPurse = character is the default
  const a = await joined(server.port, 'Alice');
  const b = await joined(server.port, 'Bob');
  t.after(() => { a.close(); b.close(); });
  assert.equal(await open(a), 500);
  assert.equal(await open(b), 500);
  await talk(a);
  barter(a, 450);
  assert.equal((await goldOp(a, -450)).ok, true);
  assert.equal(await open(a), 50, 'Alice sees her own drained purse');
  assert.equal(await open(b), 500, 'Bob still trades against a full purse');
  // Bob's ContainerUpdate stream never hears Alice's purse.
  assert.equal(b.inbox.events.filter((e) => e.name === 'ContainerUpdate').length, 0);
  // Alice rests a day on HER clock: her purse refills; the world clock did not move.
  a.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest' });
  await a.waitEvent('TimeOffset');
  assert.equal(await open(a), 500, 'refilled on the character\'s own clock');
  // ...and the world clock refills everyone's view too.
  await talk(b);
  barter(b, 100);
  assert.equal((await goldOp(b, -100)).ok, true);
  assert.equal(await open(b), 400);
  server.api.world.advanceTime(24);
  assert.equal(await open(b), 500);
});

// OT3-585 leftover: a purse fall was bounded only by the gold the client's own BarterDone claimed
// to have gained. Forge the claim and the merchant paid its whole purse for nothing sold, and the
// 'sale' credit explained the gold in the pack. With prices in the content table a fall needs a
// sale the server saw (a put into that merchant's stock), and the gold it explains is bounded by
// what that sale can fetch without magic.
test('OT3-585: a forged BarterDone gold moves no purse without a sale, and explains no more than the sale could fetch', async (t) => {
  const server = await boot(t); // merchantPurse = character, merchantGoldCheck = enforce
  const prices: Record<string, number> = { gold_001: 1, iron_dagger: 10, misc_soulgem_petty: 10 };
  server.world.itemValue = (id) => prices[id];
  const a = await joined(server.port, 'Alice');
  t.after(() => a.close());
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 3 }, { id: 'misc_soulgem_petty', n: 1 }, { id: 'mystery_item', n: 1 }] });
  assert.equal(await open(a), 500);
  await talk(a);
  const put = async (itemId: string, n = 1): Promise<boolean> => {
    const opId = ++opSeq;
    a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'put', itemId, n });
    return ((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  const claim = (gold: number) => a.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [], gave: [{ id: 'iron_dagger', n: 1 }], gold });
  const noted0 = metrics.wireChecks.get({ check: 'barter_value', result: 'observed' }) ?? 0;
  const overValue = (): number => (metrics.wireChecks.get({ check: 'barter_value', result: 'observed' }) ?? 0) - noted0;
  const sales: number[] = []; // the gold each landed fall was credited as a server-seen sale
  const credit = itemSources.credit.bind(itemSources);
  t.mock.method(itemSources, 'credit', (p: Player, kind: string, id: string | undefined, n: number, cell: string) => {
    if (kind === 'sale') sales.push(n);
    return credit(p, kind as Parameters<typeof credit>[1], id, n, cell);
  });

  // The exploit: nothing sold, a BarterDone claiming 500, a purse op of -500.
  claim(500);
  const r = await goldOp(a, -500);
  assert.deepEqual([r.ok, r.reason], [false, 'refused'], 'the purse does not pay for a sale nobody made');
  assert.equal(await open(a), 500, 'the purse is untouched');
  assert.deepEqual(sales, [], 'and no gold is explained');

  // The honest sale: two daggers (base 10 each) at 7 each. The purse falls by 14, all of it a sale.
  assert.equal(await put('iron_dagger', 2), true);
  claim(14);
  assert.equal((await goldOp(a, -14)).ok, true, 'an honest sale lands');
  assert.equal(await open(a), 486);
  assert.deepEqual(sales, [14]);
  assert.equal(overValue(), 0);
  // That op closed the tally: the same daggers do not pay twice.
  claim(8);
  assert.equal((await goldOp(a, -8)).ok, false, 'the sale was spent on the op that paid for it');

  // One dagger really sold, a claim of 400 for it. The engine has no ceiling on a fortified
  // haggle, so the fall lands; but only what the dagger can fetch without magic is explained
  // (0.75 x 100/32 of base + the 1 gold floor: 26), and the rest is noted for staff.
  assert.equal(await put('iron_dagger'), true);
  claim(400);
  assert.equal((await goldOp(a, -400)).ok, true);
  assert.equal(await open(a), 86);
  assert.deepEqual(sales, [14, 26], 'a dagger worth 10 explains 26 gold, not 400');
  assert.equal(overValue(), 1, 'the rest is counted and noted for staff (barter_over_value)');

  // A filled soul gem is worth its soul times its value (at most 3 x value x value = 300 here).
  assert.equal(await put('misc_soulgem_petty'), true);
  claim(60);
  assert.equal((await goldOp(a, -60)).ok, true);
  assert.deepEqual(sales, [14, 26, 60], 'a filled petty soul gem may fetch 60');
  assert.equal(overValue(), 1);

  // An item the tables cannot price: nothing is clamped or noted on a missing fact.
  server.world.isKnownItem = () => true;
  assert.equal(await put('mystery_item'), true);
  claim(20);
  assert.equal((await goldOp(a, -20)).ok, true);
  assert.deepEqual(sales, [14, 26, 60, 20]);
  assert.equal(overValue(), 1);
});

// s161 (2026-11-16): a swap at an empty-pursed merchant (sell an item the purse cannot pay for,
// buy a cheap ware) is BarterDone{got 1, gave 1, gold -price} then a purse op of +price. Paid,
// it lands on the buyer's own purse view only; unpaid (the plain barter:buy hook, gold 0) the
// rise is refused exceeds_paid and nothing moves.
test('s161: a paid swap lands on the buyer\'s own purse view; an unpaid one is refused', async (t) => {
  const server = await boot(t); // merchantPurse = character, merchantGoldCheck = enforce
  const a = await joined(server.port, 'Alice');
  const b = await joined(server.port, 'Bob');
  t.after(() => { a.close(); b.close(); });
  const swap = (c: TestClient, gold: number) => c.sendEvent('BarterDone', { ref: REF, cellKey: '0,0',
    got: [{ id: 'common_shoes_01', n: 1 }], gave: [{ id: 'iron_cuirass', n: 1 }], gold });
  assert.equal(await open(a), 500);
  assert.equal(await open(b), 500);
  await talk(a);
  swap(a, 0);
  const unpaid = await goldOp(a, 2);
  assert.deepEqual([unpaid.ok, unpaid.reason], [false, 'refused'], 'a purse rise nobody paid for is refused');
  assert.equal(await open(a), 500, 'the refused op moved nothing');
  swap(a, -2);
  assert.equal((await goldOp(a, 2)).ok, true, 'the paid swap lands');
  assert.equal(await open(a), 502, "Alice's own view holds her trade");
  assert.equal(await open(b), 500, "Bob's view is the merchant's own purse, untouched by Alice's trade");
  await talk(b);
  swap(b, -2);
  assert.equal((await goldOp(b, 2)).ok, true, 'Bob can still trade');
  assert.equal(await open(b), 502);
  assert.equal(await open(a), 502);
});

// OT3-557: the purse op is an outbox one-shot, acked once the player's doc is written. The cell
// waited for the 45 s sweep, so a crash in between kept the sale's gold in the pack and handed
// the merchant its purse back. It is now journalled with the character (persist/atomic.ts):
// what world.db holds right after the op (no flush, no close: what a kill -9 leaves) has it.
for (const purse of ['shared', 'character'] as const) {
  test(`a landed purse op is on disk at once, before any flush (${purse} purse)`, async (t) => {
    const dir = tmpDataDir();
    const server = await boot(t, { merchantPurse: purse }, dir);
    const a = await joined(server.port, 'Alice');
    t.after(() => a.close());
    assert.equal(await open(a), 500);
    await talk(a);
    barter(a, 120);
    assert.equal((await goldOp(a, -120)).ok, true);
    const db = new DatabaseSync(join(dir, 'world', 'world.db'));
    let row: { doc: string } | undefined;
    try { row = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get('0,0') as { doc: string } | undefined; } finally { db.close(); }
    assert.ok(row, 'the cell is on disk');
    const conts = Object.values((JSON.parse(row.doc) as { containers: Record<string, { gold?: number; purses?: Record<string, { gold: number }> }> }).containers);
    const golds = conts.flatMap((c) => [c.gold, ...Object.values(c.purses ?? {}).map((v) => v.gold)]);
    assert.ok(golds.includes(380), `the purse fell on disk (golds ${JSON.stringify(golds)})`);
  });
}

// OT3-1063 finding 040: the engine closes the Barter window on every accepted offer, and the client
// sends the BarterDone and the item ops at once, but the purse delta only once every item op is
// answered (objects.lua settleBarter). A tab closed in that round trip kept the items and the gold
// while the purse never moved. The server now settles a dropped session's barter itself, on the
// merchant's lane, through the same checks; a late op of a resumed session is that same trade.
async function rejoined(port: number, name: string): Promise<TestClient> {
  const c = await TestClient.connect(port);
  await c.joinExisting(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  return c;
}

test('finding 040: a sale whose session dropped before its purse op is settled by the server, once', async (t) => {
  const server = await boot(t); // merchantPurse = character, merchantGoldCheck = enforce
  const a = await joined(server.port, 'Alice');
  assert.equal(await open(a), 500);
  await talk(a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_cuirass', n: 1 }] });
  barter(a, 120); // the sale: the purse op never comes (the tab closed)
  a.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId: ++opSeq, op: 'put', itemId: 'iron_cuirass', n: 1 }); // the goods were heard (finding 1899)
  await server.world.drain();
  a.close();
  await new Promise((r) => setTimeout(r, 200));
  await server.world.drain();
  const a2 = await rejoined(server.port, 'Alice');
  t.after(() => a2.close());
  assert.equal(await open(a2), 380, 'the merchant paid for the sale (old code: 500)');
  // The same client, its session resumed, sends the late op of that trade: answered, nothing moves.
  await talk(a2);
  const late = await goldOp(a2, -120);
  assert.equal(late.ok, true, 'the late op of the settled trade is not refused (old code: no_barter)');
  assert.equal(await open(a2), 380, 'and the purse does not fall twice');
  // ...once: a second op of that size is a new claim with no BarterDone.
  assert.equal((await goldOp(a2, -120)).ok, false);
});

test('finding 040: a dropped purchase raises the purse; a trade with a refused item op is left alone', async (t) => {
  const server = await boot(t, { merchantPurse: 'shared' });
  const a = await joined(server.port, 'Alice');
  assert.equal(await open(a), 500);
  await talk(a);
  a.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [{ id: 'iron_dagger', n: 1 }], gave: [], gold: -30 });
  a.sendEvent('PlayerItemAcquired', { id: 'iron_dagger', n: 1 }); // the goods were heard (finding 1899)
  await server.world.drain();
  a.close();
  await new Promise((r) => setTimeout(r, 200));
  await server.world.drain();
  const b = await joined(server.port, 'Bob');
  t.after(() => b.close());
  assert.equal(await open(b), 530, 'the purchase paid the shared purse (old code: 500)');

  // Bob sells, but his put is refused (he holds no such item): the client would have taken the
  // gold back, and the server cannot, so the purse is left as the session left it.
  await talk(b);
  b.sendEvent('PlayerInventory', { items: [] });
  b.sendEvent('BarterDone', { ref: REF, cellKey: '0,0', got: [], gave: [{ id: 'iron_cuirass', n: 1 }], gold: 100 });
  const opId = ++opSeq;
  b.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'put', itemId: 'iron_cuirass', n: 1 });
  const put = (await b.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
  assert.equal(put.ok, false, 'the put is refused');
  await server.world.drain();
  b.close();
  await new Promise((r) => setTimeout(r, 200));
  await server.world.drain();
  const c = await joined(server.port, 'Carol');
  t.after(() => c.close());
  assert.equal(await open(c), 530, 'no settle for a trade whose item op failed');
});

// OT3-1063 finding 1692: a swap that comes out even moves no purse, so its BarterDone stood unused for 20 s and the
// training bought after it was judged by it: refused as exceeds_paid and noted. On a slow line the fee came before the
// purse op of the sale just made, and used up the BarterDone that sale needed.
test('finding 1692: a service fee is not judged by the trade before it, and does not use it up', async (t) => {
  const server = await boot(t, { merchantPurse: 'shared' });
  const a = await joined(server.port, 'Alice');
  t.after(() => a.close());
  await open(a);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 200 }] });
  await talk(a);
  barter(a, 0);
  assert.equal((await goldOp(a, 60, true)).ok, true, 'the fee after an even swap');
  assert.equal(await open(a), 560);
  barter(a, 100);
  assert.equal((await goldOp(a, 60, true)).ok, true, 'the fee that overtook the sale');
  assert.equal((await goldOp(a, -100)).ok, true, 'the sale is paid all the same');
  assert.equal(await open(a), 520);
  assert.equal((await goldOp(a, -100, true)).ok, false, 'a fee never takes gold out');
});
