// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-969: an item's wear, charge and soul travel through a container. A row held an id and a
// count only: a filled soul gem put into a chest lost its soul on the server (the put's debit
// took it off the record, the row had nowhere for it), and a gem looted from a chest reached the
// taker's record empty -- whose honest drop OT3-965 then counted drop_soul_forged.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { addStates, checkRecordStates, creditStates, statesOverCount, takeStates, wireItems } from '../src/core/containerstates';
import { itemSources } from '../src/core/itemsource';
import { metrics } from '../src/metrics';
import { depositsOver, pruneRedundantViews, emptyCellDoc, type CellDoc, type CellStore } from '../src/persist/cellstore';
import { expireOrganicViews, ORGANIC_REFILL_HOURS } from '../src/core/worldstate';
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

test('finding 2771: a filled gem laid where an empty one had lain is a deposit, whatever the count says', () => {
  const own = [{ id: GEM, n: 1 }, { id: SWORD, n: 1 }];
  const filled = [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }, { id: SWORD, n: 1 }];
  assert.deepEqual(depositsOver(own, filled), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'scamp' }] }], 'the sword put back is the chest\'s own');
  assert.deepEqual(depositsOver(own, [{ id: SWORD, n: 3, st: [{ n: 1, condition: 9 }] }]), [{ id: SWORD, n: 2, st: [{ n: 1, condition: 9 }] }], 'two over, one of them worn');
  assert.deepEqual(depositsOver(filled, filled), [], 'what the row held filled is its own');
  assert.deepEqual(depositsOver(filled, [{ id: GEM, n: 1, st: [{ n: 1, soul: 'Scamp' }] }]), []);
  assert.deepEqual(depositsOver([{ id: GEM, n: 3 }], [{ id: GEM, n: 1, st: [{ n: 1, soul: 'rat' }] }]), [{ id: GEM, n: 1, st: [{ n: 1, soul: 'rat' }] }]);
  const cont = { items: own, stateSeq: 1, organic: true as const, views: { a: { items: filled, stateSeq: 2, atH: 0 }, b: { items: [], stateSeq: 2, atH: 0 } } };
  assert.equal(expireOrganicViews(cont as never, ORGANIC_REFILL_HOURS + 1), true);
  assert.deepEqual(Object.keys(cont.views), ['a'], 'it is filled again for who took, and keeps what somebody laid there');
});

test('OT3-1022: a record\'s states never list more units than its count; past it they are trimmed, counted and logged', () => {
  assert.deepEqual(statesOverCount([{ id: GEM, n: 3 }], { [GEM]: [{ n: 1, soul: 'rat' }, { n: 1 }] }), [], 'count 3 = 2 in states + 1 plain');
  assert.deepEqual(statesOverCount([{ id: 'Misc_SoulGem_Common', n: 1 }, { id: GEM, n: 1 }], { [GEM]: [{ n: 2, soul: 'rat' }] }), [], 'summed over entries, any spelling');
  const doc = { inventory: [{ id: GEM, n: 1 }, { id: SWORD, n: 1 }], itemStates: { [GEM]: [{ n: 1, soul: 'rat' }, { n: 1 }, { n: 1, soul: 'scamp' }] as St[], [RING]: [{ n: 1, charge: 3 }] as St[] } };
  assert.deepEqual(statesOverCount(doc.inventory, doc.itemStates), [{ id: GEM, count: 1, units: 3 }, { id: RING, count: 0, units: 1 }]);
  const before = metrics.itemStateOverflow.get({ where: 'unit' }) ?? 0;
  assert.equal(checkRecordStates(doc, 'unit', 'Tester'), 2);
  assert.deepEqual(doc.itemStates, { [GEM]: [{ n: 1, soul: 'rat' }] }, 'the fresh padding goes first, then the tail; a state for an item not held goes');
  assert.equal((metrics.itemStateOverflow.get({ where: 'unit' }) ?? 0) - before, 2);
  assert.equal(checkRecordStates(doc, 'unit'), 0, 'consistent now');
});

test('OT3-1022: a credit the server wrote into the record itself is spent: it explains no later gain', () => {
  const p = { id: 1, charId: 'c1022', accountKey: 'a1022', name: 'P' } as never;
  itemSources.credit(p, 'staff', GEM, 1); // explanation-only: the client's AdminGive brings it
  itemSources.credit(p, 'container', GEM, 2); // a take of 2 that then landed in the record
  assert.equal(itemSources.serverCredit(p, GEM), 3);
  assert.equal(itemSources.applied(p, GEM, 2), 2);
  assert.equal(itemSources.serverCredit(p, GEM), 1, 'the newest credit (the landed take\'s) is the one spent; the give still explains its gain');
  itemSources.credit(p, 'purchase', undefined, 1);
  assert.equal(itemSources.applied(p, GEM, 5), 1, 'never more than the server-seen credits there are');
  assert.equal(itemSources.serverCredit(p, GEM), 0);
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

// ------------------------------------------------------------- OT3-1022: the take credited twice

/** A's record of `id`: its count (summed over entries) and its state stacks. */
const recordOf = (server: RunningServer, charId: string, id: string) => {
  const d = server.playerStore.getCached(charId);
  return { n: (d?.inventory ?? []).filter((i) => i.id === id).reduce((s, i) => s + i.n, 0), states: d?.itemStates?.[id] ?? [] };
};
const soulsOf = (sts: St[]) => sts.filter((s) => s.soul !== undefined).map((s) => s.soul);

async function namedOp(a: TestClient, kind: 'put' | 'take', itemId: string, stacks: St[], declareFirst?: () => void): Promise<void> {
  const opId = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId, op: kind, itemId, n: 1, stacks: stacks as never });
  declareFirst?.(); // OT3-736's order: the take received, still on its lane, when the declaration is handled
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the ${kind} was refused: ${r.reason}`);
}

/** s1030 leg 2 (88b3e8a1): a filled and an empty petty gem; the filled one goes into the barrel
 *  and comes back (that take lands before its declaration), then the empty one, whose take a
 *  declaration overtakes. The first take's server-seen credit, already written into the record,
 *  stayed in the item-source ring for 30 s and "explained" the second declaration's gain: stored,
 *  nothing noted ahead or deferred, then the take landed and credited the record again (3 gems on
 *  the record of a pack holding 2: a third gem on the next relog). */
for (const order of ['declaration first (OT3-886)', 'take in flight (OT3-736)'] as const) {
  test(`OT3-1022: put the filled gem, take it, put the empty one, take it -- ${order}: the record holds 2, the soul once`, async (t) => {
    const server = await boot(t);
    const { peer, a, charId } = await enter(server, t, order.startsWith('decl') ? 'Barrelone' : 'Barreltwo', true);
    const overflow0 = await scrape(server, 'opentes3_item_state_overflow_total', 'where="credit"');
    await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1, soul: 'scamp' }, { n: 1 }] });
    await openChest(a);
    // Round 1: the filled gem in and back; each op lands before the declaration of it.
    await namedOp(a, 'put', GEM, [{ n: 1, soul: 'scamp' }]);
    await declared(peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1 }] });
    assert.deepEqual(recordOf(server, charId, GEM), { n: 1, states: [{ n: 1 }] }, 'round 1: the empty gem stayed');
    await namedOp(a, 'take', GEM, [{ n: 1, soul: 'scamp' }]);
    await declared(peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1 }] });
    let r = recordOf(server, charId, GEM);
    assert.equal(r.n, 2, 'round 1: back to two');
    assert.deepEqual(soulsOf(r.states), ['scamp'], 'round 1: the soul came back with it');
    // Round 2: the empty gem in...
    await namedOp(a, 'put', GEM, [{ n: 1 }]);
    await declared(peer, a, [{ id: GEM, n: 1 }], { [GEM]: [{ n: 1 }] });
    r = recordOf(server, charId, GEM);
    assert.equal(r.n, 1, 'round 2: one left');
    assert.deepEqual(soulsOf(r.states), ['scamp'], 'round 2: the filled one stayed');
    // ...and back, its declaration ahead of the take.
    if (order.startsWith('decl')) {
      await declared(peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1 }] });
      await namedOp(a, 'take', GEM, [{ n: 1 }]);
    } else {
      await namedOp(a, 'take', GEM, [{ n: 1 }], () => a.sendEvent('PlayerInventory', { items: [{ id: GEM, n: 2 }], itemStates: { [GEM]: [{ n: 1 }, { n: 1 }] } }));
      await new Promise((res) => setTimeout(res, 150));
    }
    r = recordOf(server, charId, GEM);
    assert.equal(r.n, 2, `round 2: the record holds the 2 gems the pack holds, not ${r.n} (the take was credited on top of the declaration that stored it)`);
    assert.deepEqual(soulsOf(r.states), ['scamp'], 'round 2: one soul');
    assert.ok(r.states.reduce((s, st) => s + (st.n ?? 1), 0) <= r.n, 'the states list no more units than the count');
    assert.deepEqual(row(server, charId), [], 'and the barrel is empty');
    // The next declaration agrees and changes nothing.
    await declared(peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1 }] });
    assert.equal(recordOf(server, charId, GEM).n, 2);
    assert.equal(await scrape(server, 'opentes3_item_state_overflow_total', 'where="credit"'), overflow0, 'no state past the count on the way');
  });
}

/** The same flaw without a take: a modified client declares again, inside 30 s, what a take that
 *  already landed brought. The landed take's credit "explained" it: stored, counted explained,
 *  never judged (the redeclare check, the budget, the implausible-gain note). */
test('OT3-1022: a take that landed explains no second copy declared after it', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Twicedeclarer', true);
  await holding(server, peer, a, [], {});
  await openChest(a);
  await op(a, 'put', GEM); // an unowned put into this character's own copy: counted, not refused
  await op(a, 'take', GEM);
  await declared(peer, a, [{ id: GEM, n: 1 }], {});
  assert.equal(recordOf(server, charId, GEM).n, 1);
  const { itemSources } = await import('../src/core/itemsource');
  const player = server.roster.get(a.playerId)!;
  assert.equal(itemSources.serverCredit(player, GEM), 0, 'the take\'s credit was spent when the take wrote the record');
  // A second gem declared out of nothing is a gain nothing server-seen explains: noted ahead, so
  // a take landing behind it moves the row and not the record (it was stored as explained).
  delete player.declaredAhead;
  await declared(peer, a, [{ id: GEM, n: 2 }], {});
  assert.equal((player.declaredAhead as Map<string, { n: number }> | undefined)?.get(GEM)?.n, 1, 'judged as an unexplained gain');
});

// The other ways an item leaves the pack and comes back by a server-seen path that writes the
// record itself: a drop picked up (ObjectTakeRequest -> valueMoved), and a merchant sale bought
// back (a take from the shared row). Each second round's declaration overtakes its op.
let temp1022 = 0;
async function dropOne(a: TestClient, recordId: string): Promise<number> {
  const tempId = ++temp1022;
  a.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true });
  return ((await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId)).value as { netId: number }).netId;
}
/** `had`: the game had it in the pack before the ask (a window was open): only then can a declaration overtake it (finding 2518). */
async function pickUp(a: TestClient, netId: number, had?: string): Promise<void> {
  const opId = ++opSeq;
  a.sendEvent('ObjectTakeRequest', { opId, net: netId, cellKey: '0,0', ...(had ? { native: true, itemId: had, n: 1 } : {}) });
  const took = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(took.ok, true, `the pickup was refused: ${took.reason}`);
}

test('OT3-1022: drop and pick up twice, the second pickup overtaken by its declaration: counted once', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Dropper', true);
  await holding(server, peer, a, [{ id: SWORD, n: 2 }], { [SWORD]: [{ n: 1, condition: 37 }, { n: 1 }] });
  for (const round of [1, 2]) {
    const net = await dropOne(a, SWORD);
    await declared(peer, a, [{ id: SWORD, n: 1 }], { [SWORD]: [{ n: 1 }] });
    assert.equal(recordOf(server, charId, SWORD).n, 1, `round ${round}: one left after the drop`);
    if (round === 2) await declared(peer, a, [{ id: SWORD, n: 2 }], { [SWORD]: [{ n: 1 }, { n: 1 }] });
    await pickUp(a, net, round === 2 ? SWORD : undefined);
    if (round === 1) await declared(peer, a, [{ id: SWORD, n: 2 }], { [SWORD]: [{ n: 1 }, { n: 1 }] });
    assert.equal(recordOf(server, charId, SWORD).n, 2, `round ${round}: two after the pickup, not ${recordOf(server, charId, SWORD).n}`);
  }
});

test('OT3-1022: sell to a merchant and buy back twice, the second buy overtaken by its declaration: counted once', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Haggler', true);
  const SHOP = { __refnum: { index: 1022, contentFile: 0 } };
  await holding(server, peer, a, [{ id: RING, n: 1 }], {});
  a.sendEvent('ContainerOpen', { ref: SHOP as never, cellKey: '0,0', gold: 500, contents: [{ id: SWORD, n: 1 }] });
  await a.waitEvent('ContainerState');
  const shopOp = async (kind: 'put' | 'take') => {
    const opId = ++opSeq;
    a.sendEvent('ContainerOpRequest', { ref: SHOP as never, cellKey: '0,0', opId, op: kind, itemId: RING, n: 1 });
    const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `the ${kind} was refused: ${r.reason}`);
  };
  for (const round of [1, 2]) {
    await shopOp('put');
    await declared(peer, a, [], {});
    assert.equal(recordOf(server, charId, RING).n, 0, `round ${round}: sold`);
    if (round === 2) await declared(peer, a, [{ id: RING, n: 1 }], {});
    await shopOp('take');
    if (round === 1) await declared(peer, a, [{ id: RING, n: 1 }], {});
    assert.equal(recordOf(server, charId, RING).n, 1, `round ${round}: bought back once, not ${recordOf(server, charId, RING).n}`);
  }
});

// ------------------------------------- OT3-1024 (s1030's retry): the body's order is not the owner's

/** What the owner's client does with a SelfItemStates bucket (reconcile.lua applyItemStates up to
 *  OT3-1024): walks its own stacks in order, writes each stateful entry's fields, never clears. */
function clientWrites(stacks: St[], bucket: St[]): St[] {
  const out = stacks.map((s) => ({ ...s }));
  let si = 0;
  for (const st of bucket) {
    if (si >= out.length) break;
    if (st.soul !== undefined) out[si]!.soul = st.soul;
    if (st.condition !== undefined) out[si]!.condition = st.condition;
    if (st.charge !== undefined) out[si]!.charge = st.charge;
    si += 1; // every stack here is one item
  }
  return out;
}

test('OT3-1024: alignToRecord keeps the record\'s order and pairs the body\'s units by state', async () => {
  const { alignToRecord } = await import('../src/core/stalestates');
  const take = (theirs: St) => ({ ...theirs });
  // The body holds the two gems the other way round: nothing moves.
  assert.deepEqual(alignToRecord([{ n: 1 }, { n: 1, soul: 'scamp' }], [{ n: 1, soul: 'scamp' }, { n: 1 }], 2, take),
    [{ n: 1, soul: 'scamp' }, { n: 1 }]);
  // ...nor with the empty one a plain unit the record lists no state for (listed now, at the back).
  assert.deepEqual(alignToRecord([{ n: 1 }, { n: 1, soul: 'scamp' }], [{ n: 1, soul: 'scamp' }], 2, take), [{ n: 1, soul: 'scamp' }, { n: 1 }]);
  // A soul the body trapped lands on an empty unit, the record's filled one keeps its own.
  assert.deepEqual(alignToRecord([{ n: 1, soul: 'rat' }, { n: 1, soul: 'scamp' }], [{ n: 1, soul: 'scamp' }, { n: 1 }], 2, take),
    [{ n: 1, soul: 'scamp' }, { n: 1, soul: 'rat' }]);
  // Wear lands on the stack it is (nearest condition), a split stack of the body is one stack here.
  assert.deepEqual(alignToRecord([{ n: 1, condition: 90 }, { n: 1, condition: 20 }], [{ n: 1, condition: 25 }, { n: 1, condition: 100 }], 2, take),
    [{ n: 1, condition: 20 }, { n: 1, condition: 90 }]);
  assert.deepEqual(alignToRecord([{ n: 1, soul: 'rat' }, { n: 1, soul: 'rat' }], [{ n: 2, soul: 'rat' }], 2, take), [{ n: 2, soul: 'rat' }]);
  // The merge sees the record stack index (-1: a plain unit).
  const seen: number[] = [];
  alignToRecord([{ n: 3 }], [{ n: 1, condition: 5 }, { n: 1 }], 3, (t2, _m, i) => { seen.push(i); return t2; });
  assert.deepEqual(seen.sort(), [-1, 0, 1]);
});

test('OT3-1024: an empty gem dropped and picked up goes to the back of the owner\'s pack only: the body\'s report does not put the filled gem\'s soul on it', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Gemorder', true);
  // The owner's pack: the empty gem first, the filled one behind it; the body agrees.
  await holding(server, peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] });
  server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
  await declared(peer, a, [{ id: GEM, n: 2 }], { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] });
  // The empty gem (the first stack) is dropped and picked up: on the owner's engine it rejoins at
  // the END. The drop's declaration and the pickup's come before the body sheds anything.
  const net = await dropOne(a, GEM);
  await pickUp(a, net);
  let owner: St[] = [{ n: 1, soul: 'scamp' }, { n: 1 }];
  server.roster.get(a.playerId)!.sheetSentAt = 0; // finding 2030: the sheet of the minute is due, so an unchanged pack goes too
  await declared(peer, a, [{ id: GEM, n: 2 }], { [GEM]: owner });
  assert.deepEqual(soulsOf(recordOf(server, charId, GEM).states), ['scamp']);
  // The body still holds them in the old order and reports so.
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { [GEM]: [{ n: 1 }, { n: 1, soul: 'scamp' }] } }] });
  const sent = ((await a.waitEvent('SelfItemStates')).value as { itemStates: States }).itemStates[GEM]
    ?? recordOf(server, charId, GEM).states; // finding 1700: not told, the page has it; what it would have been told
  owner = clientWrites(owner, sent);
  assert.deepEqual(owner.map((s) => s.soul ?? null), ['scamp', null],
    `the owner's engine, handed ${JSON.stringify(sent)}, holds ${JSON.stringify(owner)}: the soul was copied onto the empty gem`);
  const r = recordOf(server, charId, GEM);
  assert.equal(r.n, 2);
  assert.deepEqual(soulsOf(r.states), ['scamp'], 'one soul on the record');
  assert.equal(r.states[0]?.soul, 'scamp', 'in the owner\'s order');
});

// ------------------------------- OT3-1775 (finding 362): a filled gem bought back recharges

test('OT3-1775: a filled gem sold to a merchant and bought back keeps its soul, and recharging from it is not clipped', async (t) => {
  const server = await boot(t);
  const { peer, a, charId } = await enter(server, t, 'Recharger', true);
  const SHOP = { __refnum: { index: 1775, contentFile: 0 } };
  await holding(server, peer, a, [{ id: GEM, n: 1 }, { id: RING, n: 1 }], { [GEM]: [{ n: 1, soul: 'scamp' }], [RING]: [{ n: 1, charge: 10 }] });
  a.sendEvent('ContainerOpen', { ref: SHOP as never, cellKey: '0,0', gold: 500, contents: [] });
  await a.waitEvent('ContainerState');
  const shopOp = async (kind: 'put' | 'take') => {
    const opId = ++opSeq;
    a.sendEvent('ContainerOpRequest', { ref: SHOP as never, cellKey: '0,0', opId, op: kind, itemId: GEM, n: 1 });
    const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `the ${kind} was refused: ${r.reason}`);
  };
  await shopOp('put');
  assert.equal(record(server, charId, GEM), undefined, 'sold: the soul left the record with the gem');
  await shopOp('take');
  assert.deepEqual(record(server, charId, GEM), [{ n: 1, soul: 'scamp' }], 'bought back: the merchant row\'s soul is on the record again');
  // The recharge: the gem is used up, the ring's charge rises. Credited, not clipped.
  const got = await declared(peer, a, [{ id: RING, n: 1 }], { [RING]: [{ n: 1, charge: 60 }] });
  assert.equal(got?.[RING]?.[0]?.charge, 60, `the recharge from the bought gem was clipped to ${got?.[RING]?.[0]?.charge}`);
  // The control: a second rise with no gem left to explain it is still clipped.
  // (The body has the record's figure already, so the simulator is told nothing: finding 2030. The record says it.)
  a.sendEvent('PlayerInventory', { items: [{ id: RING, n: 1 }], itemStates: { [RING]: [{ n: 1, charge: 200 }] } });
  await new Promise((r) => setTimeout(r, 300));
  const kept = record(server, charId, RING)?.[0]?.charge;
  assert.ok(kept !== undefined && kept >= 60 && kept < 61, `a rise nothing explains is kept at the record: ${kept}`);
});
