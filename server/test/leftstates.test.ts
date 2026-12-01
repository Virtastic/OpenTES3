// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-991: a stack a declaration left out of the pack, declared back, was judged as a brand-new
// item: its state had left the record (the stale path keeps no bucket for a record the pack no
// longer holds; on the fresh path the next peer report drops it), so a modified client declared a
// worn sword away and back at full condition, or a drained ring back full, for free. The states
// that left are parked now (core/leftstates.ts) and a stack the count grows by with no source the
// server saw is judged as the stack it left as.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { judgeStaleStates, type StaleCauses } from '../src/core/stalestates';
import { PARKED_MS, parkLeftStates, parkedStates, resetLeftStates, spendParked, takeRestored, unrestore } from '../src/core/leftstates';
import type { ItemStateDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const SWORD = 'iron_longsword';
const RING = 'expensive_ring_01';
const GEM = 'misc_soulgem_common';
const NONE: StaleCauses = { repairs: 0, recharges: 0, naturalCharge: 0 };
type States = Record<string, ItemStateDoc[]>;
type Items = { id: string; n: number }[];

function judge(claim: States, record: States, counts: Record<string, number>, extra: Partial<Parameters<typeof judgeStaleStates>[0]> = {},
  causes: Partial<StaleCauses> = {}) {
  return judgeStaleStates({ claim, record, countNow: new Map(Object.entries(counts)), causes: { ...NONE, ...causes }, ...extra });
}

// ------------------------------------------------------------------------------ the rule

test('judgeStaleStates returns the record stacks a declaration takes off the pack', () => {
  assert.deepEqual(judge({}, { [SWORD]: [{ n: 1, condition: 37 }] }, {}).left, { [SWORD]: [{ n: 1, condition: 37 }] },
    'a record the claim and the count leave out left whole');
  const two = judge({ [SWORD]: [{ n: 1, condition: 500 }] }, { [SWORD]: [{ n: 1, condition: 37 }, { n: 1, condition: 500 }] }, { [SWORD]: 1 });
  assert.deepEqual(two.left, { [SWORD]: [{ n: 1, condition: 37 }] }, 'of two, the one no claimed stack is');
  assert.deepEqual(judge({}, { [SWORD]: [{ n: 1, condition: 37 }] }, { [SWORD]: 1 }).left, {}, 'a held record left out of the claim did not leave');
  assert.deepEqual(judge({ [SWORD]: [{ n: 1 }] }, { [SWORD]: [{ n: 1 }] }, {}).left, {}, 'a pristine stack parks nothing');
  for (const mode of ['stale', 'fresh'] as const) {
    assert.deepEqual(judge({}, { [RING]: [{ n: 1, charge: 3 }] }, {}, { mode }).left, { [RING]: [{ n: 1, charge: 3 }] }, mode);
  }
});

test('judgeStaleStates: a stack back from the pack\'s recent past is judged as the stack it left as, on both paths', () => {
  for (const mode of ['stale', 'fresh'] as const) {
    const claim = { [SWORD]: [{ n: 1, condition: 2000 }], [RING]: [{ n: 1 }] };
    const counts = { [SWORD]: 1, [RING]: 1 };
    const asNew = judge(claim, {}, counts, { mode });
    assert.equal(asNew.states[SWORD]![0]!.condition, 2000, `${mode}: with nothing parked, a new item (the old judgement)`);
    const parked: States = { [SWORD]: [{ n: 1, condition: 37 }], [RING]: [{ n: 1, charge: 3 }] };
    const back = judge(claim, {}, counts, { mode, parked: (rid) => parked[rid] });
    assert.equal(back.states[SWORD]![0]!.condition, 37, `${mode}: declared away and back, the sword is not repaired`);
    assert.equal(back.states[RING]![0]!.charge, 3, `${mode}: nor the ring refilled`);
    assert.deepEqual(back.unbelieved.map((u) => u.field).sort(), ['charge', 'condition'], `${mode}: both counted`);
    assert.equal(back.explained.parked, 2);
    assert.deepEqual(back.fromParked[SWORD], [{ parked: 0, stored: { n: 1, condition: 37 } }]);
    const repaired = judge(claim, {}, counts, { mode, parked: (rid) => parked[rid] }, { repairs: 1, naturalCharge: 2 });
    assert.equal(repaired.states[SWORD]![0]!.condition, 2000, `${mode}: a hammer use it was repaired with stands`);
    assert.equal(repaired.states[RING]![0]!.charge, 5, `${mode}: the natural recharge stands`);
    const worn = judge({ [SWORD]: [{ n: 1, condition: 30 }] }, {}, { [SWORD]: 1 }, { mode, parked: (rid) => parked[rid] });
    assert.equal(worn.states[SWORD]![0]!.condition, 30, `${mode}: worse stands`);
    assert.equal(worn.unbelieved.length, 0);
  }
});

test('judgeStaleStates: a parked soul comes back with its gem; an emptied one stays empty, a forged one is not taken', () => {
  for (const mode of ['stale', 'fresh'] as const) {
    const parked = () => [{ n: 1, soul: 'scamp' }];
    assert.equal(judge({ [GEM]: [{ n: 1, soul: 'scamp' }] }, {}, { [GEM]: 1 }, { mode, parked }).states[GEM]![0]!.soul, 'scamp', mode);
    assert.equal(judge({ [GEM]: [{ n: 1 }] }, {}, { [GEM]: 1 }, { mode, parked }).states[GEM]![0]!.soul, undefined, `${mode}: not forced on`);
    const forged = judge({ [GEM]: [{ n: 1, soul: 'golden saint' }] }, {}, { [GEM]: 1 }, { mode, parked });
    assert.equal(forged.states[GEM]![0]!.soul, 'scamp', `${mode}: the parked soul, not the forged one`);
  }
});

test('judgeStaleStates: only the stacks the count grew by meet the parked states; held ones still pair with the record', () => {
  const rec = { [SWORD]: [{ n: 1, condition: 500 }] };
  const r = judge({ [SWORD]: [{ n: 1, condition: 500 }, { n: 1, condition: 2000 }] }, rec, { [SWORD]: 2 },
    { parked: () => [{ n: 1, condition: 37 }] });
  assert.deepEqual(r.states[SWORD]!.map((s) => s.condition), [500, 37]);
  const none = judge({ [SWORD]: [{ n: 1, condition: 500 }] }, rec, { [SWORD]: 1 }, { parked: () => { throw new Error('not asked'); } });
  assert.deepEqual(none.fromParked, {}, 'no growth: the parked states are not consulted');
});

test('leftstates: parked per character and record, spent once, bounded, gone after the window', () => {
  resetLeftStates();
  const t0 = 1_000_000;
  parkLeftStates('c1', 'Iron_Longsword', [{ n: 1, condition: 37, own: true }, { n: 1 }], t0);
  assert.deepEqual(parkedStates('c1', SWORD, t0), [{ n: 1, condition: 37 }], 'stateful stacks only, `own` dropped, any spelling');
  assert.deepEqual(parkedStates('c2', SWORD, t0), [], 'per character');
  spendParked('c1', SWORD, [{ parked: 0, stored: { n: 1, condition: 37 } }], t0 + 1);
  assert.deepEqual(parkedStates('c1', SWORD, t0 + 1), [], 'spent once');
  // The take that declaration overtook: the stored state goes, the parked one is away again.
  assert.deepEqual(takeRestored('c1', SWORD, 1, t0 + 2), [{ n: 1, condition: 37 }]);
  assert.deepEqual(takeRestored('c1', SWORD, 1, t0 + 2), [], 'once');
  assert.deepEqual(parkedStates('c1', SWORD, t0 + 2), [{ n: 1, condition: 37 }], 'parked again');
  assert.deepEqual(parkedStates('c1', SWORD, t0 + 2 + PARKED_MS + 1), [], 'gone after the window');
  for (let i = 0; i < 20; i++) parkLeftStates('c3', RING, [{ n: 1, charge: i }], t0);
  assert.equal(parkedStates('c3', RING, t0).length, 8, 'bounded per record');
  for (let i = 0; i < 40; i++) parkLeftStates('c4', `ring_${i}`, [{ n: 1, charge: 1 }], t0);
  assert.deepEqual(parkedStates('c4', 'ring_0', t0), [], 'bounded per character, the oldest first');
  assert.equal(parkedStates('c4', 'ring_39', t0).length, 1);
  assert.deepEqual(unrestore([{ n: 1, condition: 37 }, { n: 1, condition: 37 }, { n: 1, condition: 80 }], [{ n: 1, condition: 37 }]),
    [{ n: 1, condition: 37 }, { n: 1 }, { n: 1, condition: 80 }], 'unrestore: the tail-most matching stack back to pristine');
  resetLeftStates();
});

// ----------------------------------------------------------------------- end to end

const CHEST = { __refnum: { index: 301, contentFile: 0 } };
const CHEST2 = { __refnum: { index: 302, contentFile: 0 } };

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
  return { server, peer, a, charId };
}

/** A drives (its input keeps the peer's reports fresh), declares `items`, the peer reports them. */
async function driving(t: { after(fn: () => unknown): void }, server: RunningServer, peer: TestClient, a: TestClient, items: Items, reported: States): Promise<void> {
  let seq = 0;
  a.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  a.sendEvent('PlayerInventory', { items });
  await new Promise((r) => setTimeout(r, 150));
  delete server.roster.get(a.playerId)!.declaredAhead; // a pack held a while (OT3-886 keeps a first gain 30 s)
  await report(peer, a, reported);
}

async function report(peer: TestClient, a: TestClient, reported: States): Promise<void> {
  a.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: reported }] });
  await a.waitEvent('SelfItemStates');
}

/** A declares; the record's states once it has landed (the AvatarState it forwards to the peer). */
async function declare(server: RunningServer, peer: TestClient, a: TestClient, charId: string, items: Items, itemStates: States): Promise<States> {
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerInventory', { items, itemStates });
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId);
  return structuredClone(server.playerStore.getCached(charId)?.itemStates ?? {});
}

async function scrape(server: RunningServer, name: string, result: string): Promise<number> {
  const text = await (await fetch(`http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text();
  const m = new RegExp(`${name}\\{result="${result}"\\}\\s+(\\d+)`).exec(text);
  return m ? Number(m[1]) : 0;
}

const PACK = [{ id: SWORD, n: 1 }, { id: RING, n: 1 }, { id: 'gold_001', n: 100 }];
const WORN: States = { [SWORD]: [{ n: 1, condition: 37 }], [RING]: [{ n: 1, charge: 3 }] };
const FULL: States = { [SWORD]: [{ n: 1, condition: 2000 }], [RING]: [{ n: 1, charge: 900 }] };
const ONLY_GOLD = [{ id: 'gold_001', n: 100 }];

test('fresh path: declared away, dropped by the next peer report, declared back at full -- still worn, and counted', async (t) => {
  const { server, peer, a, charId } = await world(t, 'Freshaway');
  await driving(t, server, peer, a, PACK, WORN);
  assert.deepEqual(server.playerStore.getCached(charId)?.itemStates?.[SWORD], [{ n: 1, condition: 37 }]);
  await declare(server, peer, a, charId, ONLY_GOLD, {});
  await report(peer, a, {}); // the avatar shed both: the peer's report drops the records the doc no longer holds
  assert.equal(server.playerStore.getCached(charId)?.itemStates?.[SWORD], undefined, 'the state left the record');
  const kept = await scrape(server, 'opentes3_item_state_raise_total', 'kept_condition');
  const got = await declare(server, peer, a, charId, PACK, FULL);
  assert.equal(got[SWORD]?.[0]?.condition, 37, 'not repaired (the old code stored 2000)');
  const charge = got[RING]?.[0]?.charge ?? Infinity;
  assert.ok(charge >= 3 && charge < 50, `not refilled past the natural recharge (got ${charge}; the old code stored 900)`);
  assert.equal(await scrape(server, 'opentes3_item_state_raise_total', 'kept_condition'), kept + 1, 'counted as the fresh path counts a raise');
  assert.ok(await scrape(server, 'opentes3_item_state_raise_total', 'parked') >= 2);
});

test('stale path: declared away and back at full while the peer report is stale -- still worn', async (t) => {
  const { server, peer, a, charId } = await world(t, 'Staleaway');
  await driving(t, server, peer, a, PACK, WORN);
  const stale = (): void => { const p = server.roster.get(a.playerId)!; p.peerItemStatesAt = Date.now() - 6_000; p.lastInputAt = Date.now() - 6_000; };
  stale();
  let got = await declare(server, peer, a, charId, ONLY_GOLD, {});
  assert.equal(got[SWORD], undefined, 'the state left the record with the sword');
  stale();
  got = await declare(server, peer, a, charId, PACK, FULL);
  assert.equal(got[SWORD]?.[0]?.condition, 37, 'not repaired (the old code stored 2000)');
  assert.ok((got[RING]?.[0]?.charge ?? Infinity) < 50, 'not refilled (the old code stored 900)');
});

test('a real take of a fresh copy keeps its own state; so does a barter buy (gold leaves in the same declaration)', async (t) => {
  const { server, peer, a, charId } = await world(t, 'Swapper');
  await driving(t, server, peer, a, PACK, WORN);
  await declare(server, peer, a, charId, ONLY_GOLD, {});
  await report(peer, a, {});
  // A fresh sword from a chest: the take credits the record before the declaration says so.
  a.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents: [{ id: SWORD, n: 1 }] });
  await a.waitEvent('ContainerState');
  a.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId: 1, op: 'take', itemId: SWORD, n: 1 });
  const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 1)).value as { ok: boolean };
  assert.equal(r.ok, true);
  let got = await declare(server, peer, a, charId, [{ id: SWORD, n: 1 }, ...ONLY_GOLD], { [SWORD]: [{ n: 1 }] });
  assert.equal(got[SWORD]?.[0]?.condition, undefined, 'the taken sword is fresh, not the one that left');
  // A ring bought back fresh: gold leaves the pack in the same declaration.
  got = await declare(server, peer, a, charId, [{ id: SWORD, n: 1 }, { id: RING, n: 1 }, { id: 'gold_001', n: 40 }], { [SWORD]: [{ n: 1 }], [RING]: [{ n: 1 }] });
  assert.equal(got[RING]?.[0]?.charge, undefined, 'the bought ring is a new item');
});

test('a take a declaration overtook is the source of the stack it restored: fresh, and the worn one is away again (OT3-886)', async (t) => {
  const { server, peer, a, charId } = await world(t, 'Overtaker');
  await driving(t, server, peer, a, PACK, WORN);
  // The worn sword goes into one chest (a server-executed put: parked by the debit) ...
  a.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents: [] });
  await a.waitEvent('ContainerState');
  a.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId: 1, op: 'put', itemId: SWORD, n: 1 });
  assert.equal(((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 1)).value as { ok: boolean }).ok, true);
  // ... and a fresh one comes out of another, its declaration first (the take still in the outbox).
  let got = await declare(server, peer, a, charId, PACK, { [SWORD]: [{ n: 1 }], [RING]: [{ n: 1, charge: 3 }] });
  assert.equal(got[SWORD]?.[0]?.condition, 37, 'with no source yet, judged as the sword that left');
  a.sendEvent('ContainerOpen', { ref: CHEST2 as never, cellKey: '0,0', contents: [{ id: SWORD, n: 1 }] });
  await a.waitEvent('ContainerState', (v) => JSON.stringify(v).includes('302'));
  a.sendEvent('ContainerOpRequest', { ref: CHEST2 as never, cellKey: '0,0', opId: 2, op: 'take', itemId: SWORD, n: 1 });
  assert.equal(((await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 2)).value as { ok: boolean }).ok, true);
  got = structuredClone(server.playerStore.getCached(charId)?.itemStates ?? {});
  assert.equal(got[SWORD]?.[0]?.condition, undefined, 'the take landed: the sword is the fresh one it took');
  assert.equal(server.playerStore.getCached(charId)?.inventory?.find((i) => i.id === SWORD)?.n, 1, 'counted once');
  assert.deepEqual(parkedStates(charId, SWORD), [{ n: 1, condition: 37 }], 'and the worn one is away again');
});
