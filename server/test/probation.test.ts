// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// H2: a new account's first [limits] probationHours: no global chat, and one line per 5 s.
// OT3-1102 (DECISIONS-V2, delegated 2026-12-01): it no longer stops drops or sales to merchants;
// a new account's merchant sales are watched instead (observe only, [economy] newAccountSales*).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { metrics } from '../src/metrics';
import { itemSources, PENDING_MS } from '../src/core/itemsource';

async function boot(t: test.TestContext, probationHours: number, economy: Record<string, unknown> = {}) {
  delete process.env.OMW_NO_PROBATION; // helpers.ts turns probation off for every other test
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, economy: { noDrop: true, merchantPurse: 'shared', ...economy }, limits: { probationHours } } });
  process.env.OMW_NO_PROBATION = '1';
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Fresh');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 2 }] });
  await new Promise((r) => setTimeout(r, 200));
  return c;
}

const drop = (c: TestClient, tempId: number) => {
  c.sendEvent('ObjectSpawnRequest', {
    tempId, recordId: 'iron_dagger', cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1 });
  return c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId, 2500).catch(() => null);
};
const told = (c: TestClient, re: RegExp) => c.waitEvent('ChatMessage', (v) => {
  const m = v as { channel?: string; text?: string };
  return m.channel === 'server' && re.test(m.text ?? '');
}, 3000);

test('OT3-1102: a new account on probation drops into the shared world like anyone else', async (t) => {
  const c = await boot(t, 24);
  assert.ok(await drop(c, 1), 'a probation account could not drop (the blanket block is lifted)');
  c.close();
});

test('H2: a new account chats at most one line per 5 s past a burst of 3', async (t) => {
  const c = await boot(t, 24);
  const toldChat = told(c, /every 5 seconds/);
  for (let i = 0; i < 6; i++) c.sendEvent('ChatSend', { text: `hi ${i}` });
  await toldChat;
  c.close();
});

test('OT3-23: a new account cannot post to global chat and is told why', async (t) => {
  const c = await boot(t, 24);
  const toldGlobal = told(c, /cannot use global chat/);
  c.sendEvent('ChatSend', { channel: 'global', text: 'hello everyone' });
  await toldGlobal;
  c.close();
});

test('H2: probationHours = 0 turns probation off', async (t) => {
  const c = await boot(t, 0);
  assert.ok(await drop(c, 2), 'with probation off a fresh account drops normally');
  c.close();
});

// OT3-460 / OT3-1102: a new account stores things in its own chest copy AND sells into a merchant's
// shared stock (the sale used to be refused as 'contained' for the first day).
const REF = { __refnum: { index: 4343, contentFile: 0 } };
const MERCHANT = { __refnum: { index: 4344, contentFile: 0 } };
const put = async (c: TestClient, ref: typeof REF, opId: number) => {
  c.sendEvent('ContainerOpRequest', { ref, cellKey: '0,0', opId, op: 'put', itemId: 'iron_dagger', n: 1 });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId?: number }).opId === opId)).value as { ok: boolean; reason?: string };
};

test('OT3-1102: a probation account can put into its own chest view and into a merchant', async (t) => {
  const c = await boot(t, 24);
  c.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [] });
  await c.waitEvent('ContainerState');
  assert.equal((await put(c, REF, 1)).ok, true, 'a new account could not store an item in a chest');
  c.sendEvent('ContainerOpen', { ref: MERCHANT, cellKey: '0,0', contents: [], gold: 500 });
  await c.waitEvent('ContainerState', (v) => (v as { gold?: number }).gold === 500).catch(() => undefined);
  const r = await put(c, MERCHANT, 2);
  assert.deepEqual([r.ok, r.reason], [true, undefined], 'a new account\'s sale to a merchant was refused');
  c.close();
});

// OT3-1102: the sales watch. A sale (the merchant's purse falls, paid to the player) by an account in
// its first newAccountSalesHours is counted 'observed'; once the account's total passes
// newAccountSalesNoteGold it is counted 'over_threshold' (and noted once). Nothing is refused.
let opSeq = 100;
const sell = async (c: TestClient, gold: number) => {
  c.sendEvent('BarterDone', { ref: MERCHANT, cellKey: '0,0', got: [], gave: [{ id: 'iron_dagger', n: 1 }], gold });
  const opId = ++opSeq;
  c.sendEvent('ContainerOpRequest', { ref: MERCHANT, cellKey: '0,0', opId, op: 'gold', goldDelta: -gold });
  return (await c.waitEvent('ContainerOpResult', (v) => (v as { opId?: number }).opId === opId)).value as { ok: boolean; reason?: string };
};
const count = (result: string) => metrics.newAccountSales.get({ result }) ?? 0;

test('OT3-1102: a new account\'s sales land and are watched; past the threshold they are noted, never refused', async (t) => {
  const c = await boot(t, 0, { newAccountSalesNoteGold: 150 });
  c.sendEvent('ContainerOpen', { ref: MERCHANT, cellKey: '0,0', contents: [{ id: 'iron_dagger', n: 1 }], gold: 500 });
  await c.waitEvent('ContainerState', (v) => (v as { gold?: number }).gold === 500);
  c.sendEvent('DialogueLock', { ref: MERCHANT, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
  const obs0 = count('observed'), over0 = count('over_threshold');
  assert.equal((await sell(c, 100)).ok, true, 'the first sale landed');
  assert.deepEqual([count('observed') - obs0, count('over_threshold') - over0], [1, 0], 'under the threshold: observed');
  assert.equal((await sell(c, 100)).ok, true, 'a sale past the threshold still lands (observe only)');
  assert.deepEqual([count('observed') - obs0, count('over_threshold') - over0], [1, 1], 'past the threshold: noted');
  c.close();
});

test('OT3-1102: newAccountSalesHours = 0 turns the watch off', async (t) => {
  const c = await boot(t, 0, { newAccountSalesHours: 0 });
  c.sendEvent('ContainerOpen', { ref: MERCHANT, cellKey: '0,0', contents: [{ id: 'iron_dagger', n: 1 }], gold: 500 });
  await c.waitEvent('ContainerState', (v) => (v as { gold?: number }).gold === 500);
  c.sendEvent('DialogueLock', { ref: MERCHANT, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
  const before = count('observed') + count('over_threshold');
  assert.equal((await sell(c, 100)).ok, true);
  assert.equal(count('observed') + count('over_threshold'), before, 'no watch with hours = 0');
  c.close();
});

// Finding 059 (live, release 6, 2026-12-01 16:42): a refused drop goes back into the pack
// (objects.lua MP_ObjectSpawnRefused moves it back), so the next declarations show the count fall
// and rise again. The rise had no credit: item.unexplained_increase against the honest new player
// for their own loaf of bread. The refusal credits the return now, up to what they held.
test('finding 059: a refused drop put back into the pack is not an unexplained increase', async (t) => {
  itemSources.reset();
  const c = await boot(t, 24);
  c.sendEvent('ObjectSpawnRequest', {
    tempId: 7, recordId: 'iron_dagger', cellKey: '20,20', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true });
  const refused = await c.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId?: number }).tempId === 7);
  assert.equal((refused.value as { reason?: string }).reason, 'reach'); // OT3-1102: probation no longer refuses drops; an out-of-reach cell still does
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] }); // the drop, declared
  await new Promise((r) => setTimeout(r, 300));
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 2 }] }); // and back in the pack
  await new Promise((r) => setTimeout(r, 300));
  itemSources.sweep(Date.now() + PENDING_MS + 1000);
  assert.deepEqual(itemSources.worst().map((w) => [w.charId, w.unexplained]), [], 'the returned dagger read unexplained');
  // ...and the return vouches for no more than was held: a second dagger from nowhere still shows.
  c.sendEvent('ObjectSpawnRequest', {
    tempId: 8, recordId: 'iron_dagger', cellKey: '20,20', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true });
  await c.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId?: number }).tempId === 8);
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 4 }] });
  await new Promise((r) => setTimeout(r, 300));
  itemSources.sweep(Date.now() + PENDING_MS + 1000);
  assert.equal(itemSources.worst().length, 1, 'a gain past the returned count was explained by the refusal');
  c.close();
});

test('finding 059: the pack without it was told before the drop itself: its return is no unexplained increase either', async (t) => {
  itemSources.reset();
  const c = await boot(t, 24);
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] }); // the pack overtook the drop
  c.sendEvent('ObjectSpawnRequest', {
    tempId: 9, recordId: 'iron_dagger', cellKey: '20,20', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true });
  await c.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId?: number }).tempId === 9);
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 2 }], statesSeen: 1 }); // heard, and back in the pack
  await new Promise((r) => setTimeout(r, 300));
  itemSources.sweep(Date.now() + PENDING_MS + 1000);
  assert.deepEqual(itemSources.worst().map((w) => [w.charId, w.unexplained]), [], 'the returned dagger read unexplained');
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 3 }], statesSeen: 1 }); // one from nowhere
  await new Promise((r) => setTimeout(r, 300));
  itemSources.sweep(Date.now() + PENDING_MS + 1000);
  assert.equal(itemSources.worst().length, 1, 'a gain past the returned count was explained by the refusal');
  c.close();
});
