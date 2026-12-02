// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-972: a container op names the stack it moved, and a chest's contents carry each entry's
// stateful stacks. Before, with a filled and an empty gem of one record in the pack, a put took
// the record's tail stack (put the empty gem away and the record moved the filled one), a take
// took the row's newest stateful stack whatever the client took, and the client rebuilt a chest
// from counts, so a stored filled gem showed empty until it was taken.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { parseNamedStacks, pickNamed, takeNamed, wireItems, WIRE_STACKS_PER_ENTRY } from '../src/core/containerstates';
import type { CellStore } from '../src/persist/cellstore';
import type { LTable, LValue } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_common';
const SWORD = 'iron_longsword';
const CHEST = { __refnum: { index: 302, contentFile: 0 } };
const CHEST_KEY = 'c:302:0';

type St = { n?: number; condition?: number; charge?: number; soul?: string };
type States = Record<string, St[]>;
type Items = { id: string; n: number }[];
type WireItem = { id: string; n: number; st?: St[] };

/** A Lua array of tables as the wire decodes it (lser: a Map with 1-based keys). */
function lua(list: Record<string, LValue>[]): LTable {
  return new Map(list.map((o, i) => [i + 1, new Map(Object.entries(o))] as [LValue, LValue])) as unknown as LTable;
}

// ------------------------------------------------------------------------------ the rules

test('parseNamedStacks: bounded, and only a list that covers the op\'s count names anything', () => {
  assert.deepEqual(parseNamedStacks(lua([{ n: 1 }, { n: 1, soul: 'rat' }]), 2), [{ n: 1 }, { n: 1, soul: 'rat' }]);
  assert.equal(parseNamedStacks(lua([{ n: 1 }]), 2), undefined, 'covers one of two units');
  assert.equal(parseNamedStacks(lua([{ n: 0 }]), 1), undefined);
  assert.equal(parseNamedStacks(lua([{ n: 1.5 }]), 1), undefined);
  assert.equal(parseNamedStacks(undefined, 1), undefined, 'an older client names nothing');
  assert.equal(parseNamedStacks(lua(Array.from({ length: 17 }, () => ({ n: 1 }))), 17), undefined, 'at most 16 stacks');
  assert.deepEqual(parseNamedStacks(lua([{ n: 1, condition: -3, charge: 1e9, soul: 7 as unknown as string }]), 1), [{ n: 1 }],
    'a figure out of bounds or a soul that is no record id is dropped');
});

test('pickNamed: the named stack goes to the bucket\'s tail; a soul the record does not hold matches nothing', () => {
  const bucket = [{ n: 1 }, { n: 1, soul: 'rat' }];
  assert.deepEqual(pickNamed(bucket, [{ n: 1 }], undefined), { bucket: [{ n: 1, soul: 'rat' }, { n: 1 }], matched: 1 });
  assert.deepEqual(bucket, [{ n: 1 }, { n: 1, soul: 'rat' }], 'the input is not changed');
  assert.deepEqual(pickNamed(bucket, [{ n: 1, soul: 'golden saint' }], undefined).matched, 0, 'never a state the record lacks');
  // A stack bigger than the piece splits; the piece goes last.
  assert.deepEqual(pickNamed([{ n: 3 }, { n: 1, soul: 'rat' }], [{ n: 2 }], undefined).bucket, [{ n: 1 }, { n: 1, soul: 'rat' }, { n: 2 }]);
  // Wear: the nearest condition; a stack with none is fresh (the record's maximum).
  assert.deepEqual(pickNamed([{ n: 1, condition: 37 }, { n: 1 }], [{ n: 1, condition: 37 }], { h: 800 }).bucket, [{ n: 1 }, { n: 1, condition: 37 }]);
  assert.deepEqual(pickNamed([{ n: 1 }, { n: 1, condition: 37 }], [{ n: 1, condition: 800 }], { h: 800 }).bucket, [{ n: 1, condition: 37 }, { n: 1 }]);
});

test('takeNamed: the row\'s stack nearest the named one leaves, a fresh unit included; else newest first', () => {
  const e = { id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] };
  assert.deepEqual(takeNamed(e, 1, [{ n: 1 }], undefined), { moved: [], matched: 1 }, 'the empty gem was taken: no soul leaves');
  assert.deepEqual(e.st, [{ n: 1, soul: 'scamp' }], 'the filled one stays in the row');
  const f = { id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] };
  assert.deepEqual(takeNamed(f, 1, [{ n: 1, soul: 'golden saint' }], undefined).moved, [{ n: 1, soul: 'scamp' }],
    'a named soul the row does not hold matches nothing: newest first, as before, and never the named soul');
  const g = { id: SWORD, n: 2, st: [{ n: 1, condition: 37 }, { n: 1, condition: 500 }] };
  assert.deepEqual(takeNamed(g, 1, [{ n: 1, condition: 37 }], { h: 800 }).moved, [{ n: 1, condition: 37 }]);
  assert.deepEqual(g.st, [{ n: 1, condition: 500 }]);
});

test('wireItems: each entry\'s stateful stacks, fitted to its count and bounded', () => {
  assert.deepEqual(wireItems([{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }, { id: SWORD, n: 1 }]),
    [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }, { id: SWORD, n: 1 }]);
  assert.deepEqual(wireItems([{ id: GEM, n: 1, st: [{ n: 1, soul: 'rat' }, { n: 1, soul: 'scamp' }] }]), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }],
    'never more state than units (a phase delta lowered the count)');
  const many = Array.from({ length: 40 }, (_, i) => ({ n: 1, condition: i }));
  assert.equal(wireItems([{ id: SWORD, n: 40, st: many }])[0]!.st!.length, WIRE_STACKS_PER_ENTRY);
});

// ----------------------------------------------------------------------- end to end

async function boot(t: { after(fn: () => unknown): void }) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  return server;
}

async function enter(server: RunningServer, t: { after(fn: () => unknown): void }, name: string) {
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew(name)).playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  return { peer, a, charId: server.roster.get(a.playerId)!.charId };
}

/** A declares its pack, then the peer reports the avatar's states for it (containeritemstates.test.ts). */
async function holding(server: RunningServer, peer: TestClient, a: TestClient, items: Items, reported: States): Promise<void> {
  a.sendEvent('PlayerInventory', { items });
  await new Promise((r) => setTimeout(r, 150));
  delete server.roster.get(a.playerId)!.declaredAhead;
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
  await a.waitEvent('SelfItemStates');
}

async function openChest(a: TestClient): Promise<WireItem[]> {
  a.inbox.events.length = 0;
  a.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents: [] });
  return ((await a.waitEvent('ContainerState')).value as { items: WireItem[] }).items;
}

let opSeq = 0;
async function op(a: TestClient, kind: 'put' | 'take', itemId: string, n: number, stacks?: St[]): Promise<void> {
  const opId = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId, op: kind, itemId, n, ...(stacks ? { stacks } : {}) });
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the ${kind} was refused: ${r.reason}`);
}

const record = (server: RunningServer, charId: string, id: string): St[] | undefined => server.playerStore.getCached(charId)?.itemStates?.[id];
const row = (server: RunningServer, charId: string) => {
  const c = (server.world as unknown as { cells: CellStore }).cells.getCached('0,0')?.containers[CHEST_KEY];
  return c?.views?.[charId]?.items ?? c?.items ?? [];
};

test('an empty gem put away beside a filled one: the named empty gem goes in, the filled one stays on the record', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemsorter');
  // The filled gem is the record's TAIL stack: the old rule moved it whatever was put away.
  await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'rat' }] });
  await openChest(a);
  await op(a, 'put', GEM, 1, [{ n: 1 }]);
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'rat' }], 'the filled gem is still on the record (the old rule moved it)');
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 1 }], 'and the chest holds the empty one');
});

test('OT3-1456: the empty gem the bucket does not list is put away; the filled one keeps its soul on the record (s1030 leg 2 round 2)', async (t) => {
  // pickNamed: a fresh unit past the bucket is a candidate, so the tail walk takes it, not the soul.
  assert.deepEqual(pickNamed([{ n: 1, soul: 'rat' }], [{ n: 1 }], undefined, 2), { bucket: [{ n: 1, soul: 'rat' }, { n: 1 }], matched: 1 });
  assert.deepEqual(pickNamed([{ n: 1, soul: 'rat' }], [{ n: 1 }], undefined, 3).bucket, [{ n: 1, soul: 'rat' }, { n: 1 }, { n: 1 }]);
  assert.equal(pickNamed([{ n: 1, soul: 'rat' }], [{ n: 1 }], undefined, 1).matched, 0, 'no fresh unit: nothing to match');
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemunlisted');
  // Two gems, the record listing only the filled one (the empty one is plain past the bucket).
  await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'rat' }] });
  server.playerStore.update(charId, (doc) => { doc.itemStates![GEM] = [{ n: 1, soul: 'rat' }]; });
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'rat' }]);
  await openChest(a);
  await op(a, 'put', GEM, 1, [{ n: 1 }]);
  assert.deepEqual(record(server, charId, GEM)?.filter((s) => s.soul !== undefined), [{ n: 1, soul: 'rat' }],
    'the filled gem keeps its soul on the record (the old rule debited the bucket\'s tail: the filled gem)');
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 1 }], 'and the chest holds the empty one');
});

test('a worn sword named by its wear is the one that goes in', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Swordsorter');
  await holding(server, peer, a, [{ id: SWORD, n: 2 }], { [SWORD]: [{ n: 1, condition: 37 }, { n: 1, condition: 800 }] });
  await openChest(a);
  await op(a, 'put', SWORD, 1, [{ n: 1, condition: 37 }]);
  assert.deepEqual(record(server, charId, SWORD), [{ n: 1, condition: 800 }]);
  assert.deepEqual(row(server, charId), [{ id: SWORD, n: 1, st: [{ n: 1, condition: 37 }] }]);
});

test('an op without stacks (an older client) keeps today\'s rule, and a named soul the record lacks creates nothing', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Oldclient');
  await holding(server, peer, a, [{ id: GEM, n: 3 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'rat' }, { n: 1, soul: 'scamp' }] });
  await openChest(a);
  await op(a, 'put', GEM, 1);
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }], 'no names: the tail stack, as before');
  await op(a, 'put', GEM, 1, [{ n: 1, soul: 'golden saint' }]);
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }, { n: 1, soul: 'rat' }] }],
    'a forged name matches nothing: the tail rule, and no golden saint anywhere');
  assert.deepEqual(record(server, charId, GEM), [{ n: 1 }]);
});

test('a take names the empty gem: the row keeps the filled one; then the named filled one comes out', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemtaker');
  await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] });
  await openChest(a);
  await op(a, 'put', GEM, 2, [{ n: 1 }, { n: 1, soul: 'scamp' }]);
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }]);
  await op(a, 'take', GEM, 1, [{ n: 1 }]);
  assert.equal(record(server, charId, GEM)?.some((s) => s.soul !== undefined) ?? false, false, 'the empty gem reached the record empty (the old rule handed it the soul)');
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }], 'the filled gem is still in the chest');
  await op(a, 'take', GEM, 1, [{ n: 1, soul: 'scamp' }]);
  assert.equal(record(server, charId, GEM)?.filter((s) => s.soul === 'scamp').length, 1);
  assert.deepEqual(row(server, charId), []);
});

test('the chest\'s contents carry each entry\'s stateful stacks: ContainerState and WorldCellState', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemviewer');
  await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] });
  await openChest(a);
  await op(a, 'put', GEM, 2);
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }]);
  assert.deepEqual(await openChest(a), [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }], 'the reopen names the soul (the wire was id and count)');
  a.inbox.events.length = 0;
  a.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const cell = (await a.waitEvent('WorldCellState', (v) => (v as { cellKey?: string }).cellKey === '0,0')).value as
    { containers?: Record<string, { items: WireItem[] }> };
  assert.deepEqual(cell.containers?.[CHEST_KEY]?.items, [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }], 'so does the cell state a relog rebuilds from');
});

// ------------------------------------------------- OT3-975: the relayed delta names its stacks

// A merchant (a purse on the first open): a SHARED row, whose ops are relayed to every viewer.
const MERCHANT = { __refnum: { index: 975, contentFile: 0 } };
type Update = { delta?: { itemId: string; dn: number; st?: St[] } };

test('deltaStates: the moved stacks\' states, fitted to the delta\'s units and bounded', async () => {
  const { deltaStates } = await import('../src/core/containerstates');
  assert.deepEqual(deltaStates([{ n: 1, soul: 'scamp', own: true }], 1), [{ n: 1, soul: 'scamp' }], 'only the three fields');
  assert.deepEqual(deltaStates([{ n: 1 }], 1), [], 'a fresh stack names nothing');
  assert.deepEqual(deltaStates([{ n: 1, soul: 'rat' }, { n: 1, soul: 'scamp' }], 1), [{ n: 1, soul: 'scamp' }], 'never more states than units: the newest');
  assert.deepEqual(deltaStates(undefined, 3), []);
  assert.equal(deltaStates(Array.from({ length: 40 }, (_, i) => ({ n: 1, condition: i })), 40).length, WIRE_STACKS_PER_ENTRY);
});

test('a filled gem sold into a merchant reaches the other viewer filled: the relayed ContainerUpdate names its soul, and so does its buy', async (t) => {
  const server = await boot(t);
  const { peer, a } = await enter(server, t, 'Gemseller');
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinAsNew('Shopwatcher');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
  await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] });
  a.sendEvent('ContainerOpen', { ref: MERCHANT as never, cellKey: '0,0', gold: 500, contents: [{ id: SWORD, n: 1 }] });
  await a.waitEvent('ContainerState');
  b.inbox.events.length = 0;
  const sell = async (stacks: St[]) => {
    const opId = ++opSeq;
    a.sendEvent('ContainerOpRequest', { ref: MERCHANT as never, cellKey: '0,0', opId, op: 'put', itemId: GEM, n: 1, stacks });
    const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `the sale was refused: ${r.reason}`);
    return ((await b.waitEvent('ContainerUpdate', (v) => (v as Update).delta?.itemId === GEM)).value as Update).delta!;
  };
  const filled = await sell([{ n: 1, soul: 'scamp' }]);
  assert.deepEqual(filled, { itemId: GEM, dn: 1, st: [{ n: 1, soul: 'scamp' }] },
    'the other viewer\'s update names the soul (it was { itemId, dn }: the gem showed empty there)');
  b.inbox.events.length = 0;
  const empty = await sell([{ n: 1 }]);
  assert.deepEqual(empty, { itemId: GEM, dn: 1 }, 'an empty gem names no state');
  // Somebody buys the filled one back: the other viewer is told which stack left.
  b.inbox.events.length = 0;
  const opId = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: MERCHANT as never, cellKey: '0,0', opId, op: 'take', itemId: GEM, n: 1, stacks: [{ n: 1, soul: 'scamp' }] });
  assert.equal(((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok, true);
  const bought = ((await b.waitEvent('ContainerUpdate', (v) => (v as Update).delta?.itemId === GEM)).value as Update).delta!;
  assert.deepEqual(bought, { itemId: GEM, dn: -1, st: [{ n: 1, soul: 'scamp' }] }, 'the buy names the filled gem, so the viewer removes that one');
});
