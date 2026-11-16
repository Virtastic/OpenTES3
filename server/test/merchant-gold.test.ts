// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Economy fix 1: a merchant purse op (ContainerOpRequest op=gold) is a client-stated delta. It
// is accepted only from the merchant's talker, a fall only as the other half of that player's
// own BarterDone, at a bounded rate; and with [economy] merchantPurse = character each
// character trades against its own purse view, refilled on its own clock.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { DatabaseSync } from 'node:sqlite';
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
async function goldOp(c: TestClient, goldDelta: number): Promise<{ ok: boolean; reason?: string }> {
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: '0,0', opId, op: 'gold', goldDelta });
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
