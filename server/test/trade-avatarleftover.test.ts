// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-990: A TRADE MUST NEVER REPAIR. s463 (full sweep of 01d9ab99) round 5: the worn cuirass
// (condition 100) reached its receiver at 2000, full. The path, replayed here on the wire:
//   round 4  B gives the cuirass to A. B's avatar on the peer still carries it (the body sheds on
//            the next AvatarState, and the trade's hold delays that) -- a copy it had re-added
//            fresh, at full condition -- and its report named it. The merge wrote that bucket
//            onto B's doc, which held no cuirass.
//   round 5  A gives it back (with a chest put refused trade_locked between the lock and the
//            accept, the declaration overtaking the put op). moveStates APPENDED A's worn entry
//            behind B's leftover: B's TradeApply said [{2000}, {100}] for one cuirass, and B's
//            client wrote the first.
// Fixed twice: a peer report of a record the doc does not list is not merged
// (playerstate.ts handleAvatarItemStatesBatch), and a trade fits both sides' buckets to their
// packs before it moves anything (trade.ts fitStates).

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import type { ItemStateDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-990';
const CHEST = { __refnum: { index: 301, contentFile: 0 } };
const C = 'iron_cuirass';
const WORN = 100, NEW = 2000;
type States = Record<string, ItemStateDoc[]>;

async function world(t: { after(fn: () => unknown): void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const mk = async (name: string) => {
    const c = await TestClient.connect(server.port);
    const w = await c.joinAsNew(name);
    c.playerId = w['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return c;
  };
  const a = await mk('Ana'), b = await mk('Ben');
  t.after(() => { a.close(); b.close(); });
  // Both drive (input frames), so the peer's avatar reports are taken (the fresh path).
  let seq = 0;
  const timer = setInterval(() => { seq++; a.sendInput({ move: 0 }, seq); b.sendInput({ move: 0 }, seq); }, 100);
  t.after(() => clearInterval(timer));
  a.sendInput({ move: 0 }, ++seq); b.sendInput({ move: 0 }, seq);
  return { server, peer, a, b };
}

const statesOf = (server: RunningServer, c: TestClient): States =>
  structuredClone(server.playerStore.getCached(server.roster.get(c.playerId)!.charId)?.itemStates ?? {});
const invOf = (server: RunningServer, c: TestClient, id: string): number =>
  (server.playerStore.getCached(server.roster.get(c.playerId)!.charId)?.inventory ?? []).filter((i) => i.id === id).reduce((s, i) => s + i.n, 0);

/** The peer reports c's avatar; resolves once the merge has run (its SelfItemStates). */
async function report(c: TestClient, peer: TestClient, itemStates: States): Promise<void> {
  c.inbox.events.length = 0;
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: c.playerId, itemStates }] });
  await c.waitEvent('SelfItemStates');
}
/** c declares its pack; resolves once it has landed (the AvatarState it sends the peer). */
async function declare(c: TestClient, peer: TestClient, items: { id: string; n: number }[], itemStates: States): Promise<void> {
  peer.inbox.events.length = 0;
  c.sendEvent('PlayerInventory', { items, itemStates });
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === c.playerId);
}

async function lockBoth(g: TestClient, r: TestClient, gName: string, rName: string): Promise<void> {
  g.sendEvent('TradeRequest', { name: rName });
  await r.waitEvent('TradeAsk');
  r.sendEvent('TradeAccept', { name: gName });
  await g.waitEvent('TradeState');
  g.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: C, n: 1 }]) });
  await r.waitEvent('TradeState', (v) => (v as { theirs: unknown[] }).theirs.length === 1);
  r.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 1 }]) });
  await g.waitEvent('TradeState', (v) => (v as { theirs: unknown[] }).theirs.length === 1);
  const st = (v: unknown) => v as { myStage: number; theirStage: number };
  g.sendEvent('TradeConfirm', {});
  await g.waitEvent('TradeState', (v) => st(v).myStage === 1);
  r.sendEvent('TradeConfirm', {});
  await g.waitEvent('TradeState', (v) => st(v).theirStage === 1);
}
/** Both accept; the receiver's TradeApply. */
async function acceptBoth(server: RunningServer, g: TestClient, r: TestClient): Promise<{ add: unknown[]; states?: States }> {
  r.inbox.events.length = 0;
  g.sendEvent('TradeConfirm', {});
  await r.waitEvent('TradeState', (v) => (v as { theirStage: number }).theirStage === 2);
  r.sendEvent('TradeConfirm', {});
  const apply = (await r.waitEvent('TradeApply')).value as { id: number; add: unknown[]; states?: States };
  for (const c of [g, r]) c.sendEvent('TradeApplied', { id: apply.id, short: [] }); // finding 652: what was handed over is free again
  await new Promise((res) => setTimeout(res, 100));
  // Both clients applied it (their declarations are held until then).
  for (const c of [g, r]) server.roster.get(c.playerId)!.tradeHoldUntil = undefined;
  return apply;
}

test('s463 rounds 4 and 5: the avatar\'s leftover copy is not the receiver\'s state, and the worn cuirass arrives worn', async (t) => {
  const { server, peer, a, b } = await world(t);
  // B holds the worn cuirass (round 3 gave it to B); B's avatar re-added it fresh (the state
  // gate did not write the doc's wear onto the new body): its reports say 2000, the merge keeps
  // the worn figure (per field, the lower).
  await declare(b, peer, [{ id: C, n: 1 }, { id: 'gold_001', n: 50 }], { [C]: [{ n: 1, condition: WORN }] });
  await declare(a, peer, [{ id: 'gold_001', n: 50 }], {});
  await report(b, peer, { [C]: [{ n: 1, condition: NEW }], gold_001: [{ n: 50 }] });
  assert.deepEqual(statesOf(server, b)[C], [{ n: 1, condition: WORN }], 'the per-field merge keeps the wear');

  // Round 4: B gives it to A ('other': nothing of the offer moves in between).
  await lockBoth(b, a, 'Ben', 'Ana');
  const r4 = await acceptBoth(server, b, a);
  assert.deepEqual(r4.states?.[C], [{ n: 1, condition: WORN }], 'round 4 hands it over worn');
  // B's avatar still carries its fresh copy, and reports it.
  await report(b, peer, { [C]: [{ n: 1, condition: NEW }], gold_001: [{ n: 51 }] });
  assert.equal(invOf(server, b, C), 0);
  assert.equal(statesOf(server, b)[C], undefined, 'a report of a record B does not hold writes no state onto B\'s doc');
  await declare(a, peer, [{ id: 'gold_001', n: 49 }, { id: C, n: 1 }], { [C]: [{ n: 1, condition: WORN }] });

  // Round 5: A offers it back; both lock; A's put of it into A's chest: the client's engine
  // moved it, its declaration overtakes the put op, the put is refused, the cuirass comes back.
  a.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [] });
  await a.waitEvent('ContainerState');
  await lockBoth(a, b, 'Ana', 'Ben');
  await declare(a, peer, [{ id: 'gold_001', n: 49 }], {});
  await report(a, peer, { gold_001: [{ n: 49 }] }); // the avatar shed it
  a.sendEvent('ContainerOpRequest', { ref: CHEST, cellKey: '0,0', opId: 1, op: 'put', itemId: C, n: 1 });
  const put = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.deepEqual([put.ok, put.reason], [false, 'trade_locked']);
  await declare(a, peer, [{ id: 'gold_001', n: 49 }, { id: C, n: 1 }], { [C]: [{ n: 1, condition: WORN }] });
  await report(a, peer, { gold_001: [{ n: 49 }], [C]: [{ n: 1, condition: NEW }] }); // the avatar re-added it fresh
  assert.deepEqual(statesOf(server, a)[C], [{ n: 1, condition: WORN }]);
  // B's avatar is still reporting its leftover.
  await report(b, peer, { [C]: [{ n: 1, condition: NEW }], gold_001: [{ n: 51 }] });

  const r5 = await acceptBoth(server, a, b);
  assert.deepEqual(r5.add, [{ id: C, n: 1 }]);
  assert.deepEqual(r5.states?.[C], [{ n: 1, condition: WORN }], 'one cuirass, one entry: worn (it was [{2000}, {100}])');
  assert.deepEqual(statesOf(server, b)[C], [{ n: 1, condition: WORN }], 'B\'s record holds it worn');
  assert.equal(statesOf(server, a)[C], undefined, 'and A\'s none');
});

test('the peer report still merges every record the doc lists (OT3-961 unchanged)', async (t) => {
  const { server, peer, a } = await world(t);
  await declare(a, peer, [{ id: C, n: 1 }, { id: 'misc_soulgem_common', n: 1 }], { [C]: [{ n: 1, condition: WORN }] });
  await report(a, peer, { [C]: [{ n: 1, condition: 60 }], misc_soulgem_common: [{ n: 1, soul: 'scamp' }], iron_dagger: [{ n: 1, condition: 5 }] });
  const st = statesOf(server, a);
  assert.deepEqual(st[C], [{ n: 1, condition: 60 }], 'the peer\'s wear lands');
  assert.deepEqual(st['misc_soulgem_common'], [{ n: 1, soul: 'scamp' }], 'the peer\'s trap lands');
  assert.equal(st['iron_dagger'], undefined, 'a record the pack does not hold is not stored');
});
