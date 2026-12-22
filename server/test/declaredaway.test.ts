// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-992: a drop or put whose PlayerInventory declaration got there first (OT3-591) lost the
// record's state: the declaration had already taken the stack and its state off the record, so the
// drop's placement was judged against nothing (the claim stood: a worn cuirass dropped at full
// condition was placed repaired) and the put's container row got a pristine copy (a free repair,
// honest clients too). The declaration parks the states it took (core/leftstates.ts, OT3-991,
// tagged declared); the drop is judged against them and the put's row takes them, spent once.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { declaredLeftStates, parkLeftStates, parkedStates, resetLeftStates, spendDeclaredLeft, spendParked, takeRestored } from '../src/core/leftstates';
import type { CellStore } from '../src/persist/cellstore';
import type { ItemStateDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const CUIRASS = 'iron_cuirass';
const GEM = 'misc_soulgem_common';
const GOLD = { id: 'gold_001', n: 100 };
const CHEST = { __refnum: { index: 301, contentFile: 0 } };
const CHEST_KEY = 'c:301:0';
type States = Record<string, ItemStateDoc[]>;
type Items = { id: string; n: number }[];

// ------------------------------------------------------------------------------ the module

test('leftstates: declared-away states are their own list, spent once by state, parked again soulless', () => {
  resetLeftStates();
  const t0 = 2_000_000;
  parkLeftStates('c1', CUIRASS, [{ n: 1, condition: 80 }], t0); // a server-executed op parked this one
  parkLeftStates('c1', CUIRASS, [{ n: 1, condition: 37 }], t0, true); // a declaration this one
  assert.deepEqual(declaredLeftStates('c1', CUIRASS, t0), [{ n: 1, condition: 37 }], 'only what a declaration took');
  assert.equal(parkedStates('c1', CUIRASS, t0).length, 2, 'a redeclare still sees both (OT3-991)');
  spendDeclaredLeft('c1', CUIRASS, [{ n: 1, condition: 80 }], t0); // not a declared one: nothing
  assert.deepEqual(declaredLeftStates('c1', CUIRASS, t0), [{ n: 1, condition: 37 }]);
  spendDeclaredLeft('c1', CUIRASS, [{ n: 1, condition: 37 }], t0 + 1);
  assert.deepEqual(declaredLeftStates('c1', CUIRASS, t0 + 1), [], 'spent');
  assert.deepEqual(parkedStates('c1', CUIRASS, t0 + 1).map((s) => s.condition).sort(), [37, 80], 'and parked again for a redeclare');
  parkLeftStates('c1', GEM, [{ n: 1, soul: 'scamp' }, { n: 1, soul: 'scamp', charge: 5 }], t0, true);
  spendDeclaredLeft('c1', GEM, [{ n: 1, soul: 'Scamp', charge: 5 }], t0);
  assert.deepEqual(declaredLeftStates('c1', GEM, t0), [{ n: 1, soul: 'scamp' }], 'by state, any soul spelling');
  assert.deepEqual(parkedStates('c1', GEM, t0), [{ n: 1, soul: 'scamp' }, { n: 1, charge: 5 }], 'the spent one parked without its soul');
  // takeRestored keeps the tag of the stack it parks again.
  parkLeftStates('c2', CUIRASS, [{ n: 1, condition: 37 }], t0, true);
  spendParked('c2', CUIRASS, [{ parked: 0, stored: { n: 1, condition: 37 } }], t0);
  assert.deepEqual(declaredLeftStates('c2', CUIRASS, t0), []);
  takeRestored('c2', CUIRASS, 1, t0);
  assert.deepEqual(declaredLeftStates('c2', CUIRASS, t0), [{ n: 1, condition: 37 }], 'still declared away');
  resetLeftStates();
});

// ----------------------------------------------------------------------- end to end

async function world(t: { after(fn: () => unknown): void }, name: string) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 }, metrics: { enabled: true, token: 'tok' } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew(name)).playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');
  const charId = server.roster.get(a.playerId)!.charId;
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  return { server, peer, a, charId };
}

async function report(peer: TestClient, a: TestClient, reported: States): Promise<void> {
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
  await a.waitEvent('SelfItemStates');
}

/** A holds `items`, the peer reports them with `reported` (fresh for 5 s). */
async function holding(server: RunningServer, peer: TestClient, a: TestClient, items: Items, reported: States): Promise<void> {
  a.sendEvent('PlayerInventory', { items });
  await new Promise((r) => setTimeout(r, 150));
  delete server.roster.get(a.playerId)!.declaredAhead;
  await report(peer, a, reported);
}

/** A declares; resolves once it has landed (the AvatarState it forwards to the peer). */
async function declare(server: RunningServer, peer: TestClient, a: TestClient, charId: string, items: Items, itemStates: States): Promise<States> {
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates });
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  return structuredClone(server.playerStore.getCached(charId)?.itemStates ?? {});
}

let temp = 0;
async function drop(a: TestClient, recordId: string, state: ItemStateDoc) {
  const tempId = ++temp;
  a.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state });
  const ack = (await a.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId)).value as { netId: number };
  return (await a.waitEvent('ObjectPlace', (v) => (v as { netId?: number }).netId === ack.netId)).value as { netId: number; state?: ItemStateDoc };
}

let opSeq = 0;
async function put(a: TestClient, itemId: string, named?: ItemStateDoc[]): Promise<void> {
  a.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents: [] });
  await a.waitEvent('ContainerState');
  const opId = ++opSeq;
  a.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId, op: 'put', itemId, n: 1, ...(named ? { stacks: named } : {}) });
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the put was refused: ${r.reason}`);
}

const row = (server: RunningServer, charId: string) => {
  const c = (server.world as unknown as { cells: CellStore }).cells.getCached('0,0')?.containers[CHEST_KEY];
  return c?.views?.[charId]?.items ?? c?.items ?? [];
};

/** The declaration that reflects the op lands first: the cuirass leaves the pack (and, by the
 *  peer's next report, the record) before the drop or put names it. */
async function declaredAwayFirst(server: RunningServer, peer: TestClient, a: TestClient, charId: string, stale: boolean): Promise<void> {
  const age = (): void => { const p = server.roster.get(a.playerId)!; p.peerItemStatesAt = Date.now() - 6_000; p.lastInputAt = Date.now() - 6_000; };
  if (stale) age();
  const got = await declare(server, peer, a, charId, [GOLD], {});
  if (!stale) await report(peer, a, {});
  assert.equal(stale ? got[CUIRASS] : server.playerStore.getCached(charId)?.itemStates?.[CUIRASS], undefined, 'the state left the record');
}

for (const stale of [false, true]) {
  const path = stale ? 'stale' : 'fresh';
  test(`${path} path: a worn cuirass dropped after the declaration that reflects it is placed worn, not as claimed`, async (t) => {
    const { server, peer, a, charId } = await world(t, `Dropper${path}`);
    await holding(server, peer, a, [{ id: CUIRASS, n: 1 }, GOLD], { [CUIRASS]: [{ n: 1, condition: 37 }] });
    await declaredAwayFirst(server, peer, a, charId, stale);
    const placed = await drop(a, CUIRASS, { condition: 2000 });
    assert.equal(placed.state?.condition, 37, 'placed worn (the old code placed the claimed 2000)');
    assert.deepEqual(declaredLeftStates(charId, CUIRASS), [], 'the parked state is spent');
    // Declared back at full (a modified client): judged by the stack that left, still worn.
    const back = await declare(server, peer, a, charId, [{ id: CUIRASS, n: 1 }, GOLD], { [CUIRASS]: [{ n: 1, condition: 2000 }] });
    assert.equal(back[CUIRASS]?.[0]?.condition, 37, 'and a redeclare does not repair it either');
  });

  test(`${path} path: a worn cuirass put into a chest after the declaration that reflects it lands worn in the row`, async (t) => {
    const { server, peer, a, charId } = await world(t, `Putter${path}`);
    await holding(server, peer, a, [{ id: CUIRASS, n: 1 }, GOLD], { [CUIRASS]: [{ n: 1, condition: 37 }] });
    await declaredAwayFirst(server, peer, a, charId, stale);
    await put(a, CUIRASS);
    assert.deepEqual(row(server, charId).map((i) => [i.id, i.n, i.st]), [[CUIRASS, 1, [{ n: 1, condition: 37 }]]],
      'the row holds the worn cuirass (the old code stored a pristine one)');
    assert.deepEqual(declaredLeftStates(charId, CUIRASS), [], 'spent once');
  });
}

test('a filled gem put after its declaration keeps its soul in the row, and a redeclare does not hold it too', async (t) => {
  const { server, peer, a, charId } = await world(t, 'Gemrace');
  await holding(server, peer, a, [{ id: GEM, n: 1 }, GOLD], { [GEM]: [{ n: 1, soul: 'scamp' }] });
  await declare(server, peer, a, charId, [GOLD], {});
  await report(peer, a, {});
  await put(a, GEM, [{ n: 1, soul: 'scamp' }]);
  assert.deepEqual(row(server, charId).map((i) => i.st), [[{ n: 1, soul: 'scamp' }]], 'the soul went into the chest');
  const back = await declare(server, peer, a, charId, [{ id: GEM, n: 1 }, GOLD], { [GEM]: [{ n: 1, soul: 'scamp' }] });
  assert.equal(back[GEM]?.[0]?.soul, undefined, 'not in the pack as well');
});

test('with nothing parked: an in-order drop is judged by the record as before; an overtaken one is the pristine stack that left', async (t) => {
  const { server, peer, a, charId } = await world(t, 'Plaindrop');
  await holding(server, peer, a, [{ id: CUIRASS, n: 2 }, GOLD], { [CUIRASS]: [{ n: 1, condition: 37 }, { n: 1, condition: 37 }] });
  // In order (the drop before its declaration): the record speaks.
  let placed = await drop(a, CUIRASS, { condition: 2000 });
  assert.equal(placed.state?.condition, 37, 'the record\'s wear');
  // A pristine cuirass that left by a declaration parks nothing; its drop keeps its claim, and the
  // worn one the pack still holds is not what it is judged against.
  await holding(server, peer, a, [{ id: CUIRASS, n: 2 }, GOLD], { [CUIRASS]: [{ n: 1, condition: 37 }, { n: 1 }] });
  await declare(server, peer, a, charId, [{ id: CUIRASS, n: 1 }, GOLD], { [CUIRASS]: [{ n: 1, condition: 37 }] });
  assert.deepEqual(declaredLeftStates(charId, CUIRASS), [], 'nothing parked');
  placed = await drop(a, CUIRASS, { condition: 300 });
  assert.equal(placed.state?.condition, 300, 'the pristine one, as claimed');
  assert.deepEqual(server.playerStore.getCached(charId)?.itemStates?.[CUIRASS], [{ n: 1, condition: 37 }], 'the held worn one stays on the record');
  // Nor is a soul the pack still holds placed with the empty gem that left (the old code judged
  // the drop by the held filled gem: the soul was on the ground and on the record).
  await holding(server, peer, a, [{ id: GEM, n: 2 }, GOLD], { [GEM]: [{ n: 1, soul: 'scamp' }, { n: 1 }] });
  await declare(server, peer, a, charId, [{ id: GEM, n: 1 }, GOLD], { [GEM]: [{ n: 1, soul: 'scamp' }] });
  placed = await drop(a, GEM, { soul: 'scamp' });
  assert.equal(placed.state?.soul, undefined, 'the empty gem is placed empty');
  assert.deepEqual(server.playerStore.getCached(charId)?.itemStates?.[GEM], [{ n: 1, soul: 'scamp' }], 'the soul stays with the held gem');
});
