// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-969: an item's wear, charge and soul travel through a container. A row held an id and a
// count only: a filled soul gem put into a chest lost its soul on the server (the put's debit
// took it off the record, the row had nowhere for it), and a gem looted from a chest reached the
// taker's record empty -- whose honest drop OT3-965 then counted drop_soul_forged.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { addStates, creditStates, takeStates, wireItems } from '../src/core/containerstates';
import { depositsOver, pruneRedundantViews, emptyCellDoc, type CellDoc, type CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_common';
const SWORD = 'iron_longsword';
const RING = 'expensive_ring_01';
const CHEST = { __refnum: { index: 301, contentFile: 0 } };
const CHEST_KEY = 'c:301:0';

type St = { n?: number; condition?: number; charge?: number; soul?: string };
type States = Record<string, St[]>;
type Items = { id: string; n: number }[];

// ------------------------------------------------------------------------------ the rules

test('takeStates: the newest stacks leave first, a stack splits, fresh units come last', () => {
  const e = { id: GEM, n: 4, st: [{ n: 1, soul: 'scamp' }, { n: 2, soul: 'rat' }] };
  const shared = e.st;
  assert.deepEqual(takeStates(e, 1), [{ n: 1, soul: 'rat' }]);
  assert.deepEqual(e.st, [{ n: 1, soul: 'scamp' }, { n: 1, soul: 'rat' }], 'the rest of the split stack stays');
  assert.deepEqual(shared, [{ n: 1, soul: 'scamp' }, { n: 2, soul: 'rat' }], 'copy on write: a view sharing the list is untouched');
  e.n = 3;
  assert.deepEqual(takeStates(e, 3), [{ n: 1, soul: 'scamp' }, { n: 1, soul: 'rat' }], 'the third unit is fresh');
  assert.equal(e.st, undefined);
  assert.deepEqual(takeStates({ id: GEM, n: 2 }, 1), [], 'a row from before OT3-969: every unit fresh');
});

test('addStates: only stateful stacks, `own` dropped, trimmed to the entry\'s count', () => {
  const e: { id: string; n: number; st?: St[] } = { id: SWORD, n: 2 };
  addStates(e, [{ n: 1 }, { n: 1, condition: 37, own: true } as St]);
  assert.deepEqual(e.st, [{ n: 1, condition: 37 }]);
  addStates(e, [{ n: 2, condition: 10 }]);
  assert.deepEqual(e.st, [{ n: 2, condition: 10 }], 'never more state than units: the oldest goes');
  assert.deepEqual(wireItems([e]), [{ id: SWORD, n: 2, st: [{ n: 2, condition: 10 }] }], 'OT3-972: the wire carries the stateful stacks too');
});

test('creditStates: a new stack lands at the tail, padded past what the bucket does not cover', () => {
  assert.deepEqual(creditStates([], [{ n: 1, soul: 'scamp' }], 2, 1), [{ n: 2 }, { n: 1, soul: 'scamp' }],
    'two fresh gems the bucket never listed keep their place ahead of the new one');
  assert.deepEqual(creditStates([{ n: 1, soul: 'rat' }], [{ n: 1, soul: 'scamp' }], 1, 2), [{ n: 1, soul: 'rat' }, { n: 1, soul: 'scamp' }, { n: 1 }]);
  // A declaration overtook the take: the client's new (soulless) stack is in the bucket already.
  assert.deepEqual(creditStates([{ n: 1, soul: 'rat' }, { n: 1 }], [{ n: 1, soul: 'scamp' }], 2, 0), [{ n: 1, soul: 'rat' }, { n: 1, soul: 'scamp' }]);
  assert.deepEqual(creditStates([{ n: 3 }], [], 3, 1), [{ n: 3 }], 'nothing stateful moved: the bucket is as it was');
});

test('a reset keeps a deposit\'s states, and a copy differing only by a soul is not redundant', () => {
  const dep = depositsOver([{ id: GEM, n: 1 }], [{ id: GEM, n: 2, st: [{ n: 1, soul: 'scamp' }] }]);
  assert.deepEqual(dep, [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }]);
  const doc: CellDoc = emptyCellDoc();
  doc.containers[CHEST_KEY] = { items: [{ id: GEM, n: 1 }], stateSeq: 3,
    views: { a: { items: [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }], stateSeq: 4 }, b: { items: [{ id: GEM, n: 1 }], stateSeq: 4 } } };
  assert.equal(pruneRedundantViews(doc), 1);
  assert.deepEqual(Object.keys(doc.containers[CHEST_KEY]!.views ?? {}), ['a'],
    'the copy holding the filled gem stays (the key list used to filter the nested soul out: equal, dropped, soul gone)');
});

// ----------------------------------------------------------------------- end to end

async function boot(t: { after(fn: () => unknown): void }, dataDir = tmpDataDir()) {
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  return server;
}

async function enter(server: RunningServer, t: { after(fn: () => unknown): void }, name: string, fresh: boolean, peerName = 'simpeer-world') {
  const peer = await TestClient.simPeer(server.port, PEER_PASS, peerName);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = fresh ? (await a.joinAsNew(name)).playerId : (await a.joinExisting(name))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  const charId = server.roster.get(a.playerId)!.charId;
  return { peer, a, charId };
}

/** A declares its pack, then the peer reports the avatar's states for it (fresh for 5 s). The
 *  pack is one held for a while: its first declaration is not a gain a take may still explain
 *  (OT3-886 remembers that for 30 s; `ahead` keeps it, for the overtaken-take path). */
async function holding(server: RunningServer, peer: TestClient, a: TestClient, items: Items, reported: States, ahead = false): Promise<void> {
  a.sendEvent('PlayerInventory', { items });
  await new Promise((r) => setTimeout(r, 150));
  if (!ahead) delete server.roster.get(a.playerId)!.declaredAhead;
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
  await a.waitEvent('SelfItemStates');
}

async function openChest(a: TestClient, contents: Items = []): Promise<void> {
  a.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents });
  await a.waitEvent('ContainerState');
}

let opSeq = 0;
async function op(a: TestClient, kind: 'put' | 'take', itemId: string, n = 1): Promise<void> {
  const opId = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId, op: kind, itemId, n });
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the ${kind} was refused: ${r.reason}`);
}

const record = (server: RunningServer, charId: string, id: string): St[] | undefined => server.playerStore.getCached(charId)?.itemStates?.[id];
const row = (server: RunningServer, charId: string) => {
  const cells = (server.world as unknown as { cells: CellStore }).cells;
  const c = cells.getCached('0,0')?.containers[CHEST_KEY];
  return c?.views?.[charId]?.items ?? c?.items ?? [];
};

/** A's next declaration claims `claim`; what the record (and so the avatar) holds for it. */
async function declared(peer: TestClient, a: TestClient, items: Items, claim: States): Promise<States | undefined> {
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates: claim });
  const st = await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  return (st.value as { itemStates?: States }).itemStates;
}

async function scrape(server: RunningServer, metric: string, label: string): Promise<number> {
  const text = await (await fetch(`http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text();
  const m = new RegExp(`${metric}\\{${label}\\}\\s+(\\d+)`).exec(text);
  return m ? Number(m[1]) : 0;
}

test('a filled soul gem put into a chest and taken back keeps its soul, and its honest drop is no forgery', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemkeeper', true);
  await holding(server, peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1, soul: 'scamp' }] });
  await openChest(a);
  await op(a, 'put', GEM);
  assert.equal(record(server, charId, GEM), undefined, 'the soul left the record with the gem');
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }], 'and is in the chest\'s row');
  // (OT3-972: the reopen's ContainerState names it now: containernamedstacks.test.ts.)
  a.inbox.events.length = 0;
  await openChest(a);
  await op(a, 'take', GEM);
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'scamp' }], 'taken back, the soul is on the record again (it was lost)');
  assert.deepEqual(row(server, charId), [], 'and no longer in the chest');
  // The client's engine gem, rebuilt from the row's count, is empty: the record keeps the soul
  // (the client never names one) and the avatar gets it.
  assert.equal((await declared(peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1 }] }))?.[GEM]?.[0]?.soul, 'scamp');
  // OT3-965: the drop of the honestly looted gem is judged by that record: no forged soul.
  const forged = await scrape(server, 'opentes3_drop_states_total', 'result="forged_soul"');
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: GEM, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state: { soul: 'scamp' } });
  const ack = (await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === 1)).value as { netId: number };
  const placed = (await a.waitEvent('ObjectPlace', (v) => (v as { netId?: number }).netId === ack.netId)).value as { state?: St };
  assert.equal(placed.state?.soul, 'scamp', 'the looted gem is dropped filled');
  assert.equal(await scrape(server, 'opentes3_drop_states_total', 'result="forged_soul"'), forged, 'and is not counted drop_soul_forged');
  assert.ok(await scrape(server, 'opentes3_container_item_states_total', 'op="take"') >= 1);
});

test('a worn sword and a part-charged ring keep their wear and charge through a chest', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Swordkeeper', true);
  const items = [{ id: SWORD, n: 1 }, { id: RING, n: 1 }];
  await holding(server, peer, a, items, { [SWORD]: [{ n: 1, condition: 37 }], [RING]: [{ n: 1, charge: 40 }] });
  await openChest(a);
  await op(a, 'put', SWORD);
  await op(a, 'put', RING);
  assert.deepEqual(row(server, charId).map((i) => [i.id, i.st]), [[SWORD, [{ n: 1, condition: 37 }]], [RING, [{ n: 1, charge: 40 }]]]);
  await op(a, 'take', SWORD);
  await op(a, 'take', RING);
  assert.deepEqual(record(server, charId, SWORD), [{ n: 1, condition: 37 }], 'still worn (taken back at full condition, the wear was gone)');
  assert.deepEqual(record(server, charId, RING), [{ n: 1, charge: 40 }], 'still part-charged');
  const got = await declared(peer, a, items, { [SWORD]: [{ n: 1, condition: 37 }], [RING]: [{ n: 1, charge: 40 }] });
  assert.equal(got?.[SWORD]?.[0]?.condition, 37);
  assert.equal(got?.[RING]?.[0]?.charge, 40);
});

test('a stack split between the pack and a chest keeps each part\'s state', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Splitter', true);
  // Three filled gems in one stack: two go in, one stays.
  await holding(server, peer, a, [{ id: GEM, n: 3 }], { [GEM]: [{ n: 3, soul: 'scamp' }] });
  await openChest(a);
  await op(a, 'put', GEM, 2);
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'scamp' }], 'the gem left in the pack is still filled');
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 2, st: [{ n: 2, soul: 'scamp' }] }], 'both in the chest are filled');
  await op(a, 'take', GEM, 1);
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'scamp' }, { n: 1, soul: 'scamp' }]);
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }]);
});

test('an empty gem put away beside a filled one leaves the filled one in the pack; the chest\'s fresh gems stay fresh', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Sorter', true);
  // The filled gem first, two empties behind it: the put's debit takes the tail stacks.
  await holding(server, peer, a, [{ id: GEM, n: 3 }], { [GEM]: [{ n: 1, soul: 'rat' }, { n: 2 }] });
  await openChest(a, [{ id: GEM, n: 1 }]); // the chest's own (content) gem: fresh
  await op(a, 'put', GEM, 2);
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'rat' }]);
  assert.deepEqual(row(server, charId), [{ id: GEM, n: 3 }], 'nothing stateful went in');
  await op(a, 'take', GEM, 3);
  assert.deepEqual(record(server, charId, GEM)?.filter((s) => s.soul !== undefined), [{ n: 1, soul: 'rat' }], 'the take brought no soul it did not hold');
});

test('a filled gem stored in a chest keeps its soul across a server restart', async (t) => {
  const dataDir = tmpDataDir();
  const first = await boot(t, dataDir);
  {
    const { peer, a, charId } = await enter(first, t, 'Restarter', true);
    await holding(first, peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1, soul: 'golden saint' }] });
    await openChest(a);
    await op(a, 'put', GEM);
    assert.deepEqual(row(first, charId), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'golden saint' }] }]);
    a.close(); peer.close();
    await a.closed; await peer.closed;
  }
  await first.close();
  const second = await boot(t, dataDir);
  const { peer, a, charId } = await enter(second, t, 'Restarter', false, 'simpeer-world-2');
  await holding(second, peer, a, [], {});
  await openChest(a, [{ id: GEM, n: 1 }]); // a warm client's engine copy: the gem, its soul unknown to the wire
  await op(a, 'take', GEM);
  assert.deepEqual(record(second, charId, GEM), [{ n: 1, soul: 'golden saint' }], 'the stored soul came back out of the saved row');
});

test('a take a declaration overtook still lands its state on the record (OT3-886 path)', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Overtaken', true);
  await holding(server, peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1, soul: 'scamp' }] }, true);
  await openChest(a);
  await op(a, 'put', GEM);
  // The declaration of the take arrives first (the op still in the outbox): the pack's new gem
  // is in the bucket, its soul not taken from the client.
  await declared(peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1, soul: 'scamp' }] });
  assert.deepEqual(record(server, charId, GEM), [{ n: 1 }]);
  await op(a, 'take', GEM);
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'scamp' }], 'laid on the stack the declaration stored, not a second one');
  assert.equal(server.playerStore.getCached(charId)?.inventory?.find((i) => i.id === GEM)?.n, 1, 'and counted once');
});
