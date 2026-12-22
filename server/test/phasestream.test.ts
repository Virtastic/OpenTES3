// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-267: the per-viewer actor stream. A viewer never receives a puppet (pose, AI, death...) for
// an actor absent from their phase; requests on such an actor are refused; an unphased cell is
// exactly today's wire.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhaseStreamState, MAX_TAG_SET_ID } from '../src/phase/stream';
import { Interest, SYSTEM_PHASE_GROUP } from '../src/world/interest';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { ActorEntry } from '../src/proto/movement';

// ------------------------------------------------------------------ pure: the predicate + ids

test('pure: tag-set ids are stable, and present() answers untagged / in-phase / out-of-phase', () => {
  const s = new PhaseStreamState();
  assert.equal(s.peerState('c', undefined), undefined, 'an unphased cell says nothing');
  assert.equal(s.peerState('c', {}), undefined);
  assert.equal(s.phased('c'), false);
  assert.equal(s.present('c', 'c:1:0', 'K'), true, 'unphased: everything is present');

  const a = s.peerState('c', { 'c:1:0': ['K'], 'c:2:0': ['base', 'K2'], 'c:3:0': ['K2', 'base'] })!;
  assert.deepEqual(a, { cellKey: 'c', sets: { K: 1, 'K2+base': 2 } });
  assert.equal(s.present('c', 'c:1:0', 'K'), true);
  assert.equal(s.present('c', 'c:1:0', undefined), false, 'base viewer: a K-only ref is absent');
  assert.equal(s.present('c', 'c:2:0', undefined), true);
  assert.equal(s.present('c', 'c:2:0', 'K'), false);
  assert.equal(s.present('c', 'c:9:0', 'K'), true, 'untagged');
  assert.deepEqual(s.tagSet('c', 2), ['K2', 'base']);
  assert.equal(s.tagSet('c', 7), undefined);

  // A later state keeps the ids it gave out and numbers the new set after them.
  const b = s.peerState('c', { 'c:2:0': ['K2', 'base'], 'c:4:0': ['K3'] })!;
  assert.deepEqual(b.sets, { 'K2+base': 2, K3: 3 });
  assert.deepEqual(s.tagSet('c', 1), ['K'], 'a retired id still names its set (a batch already in flight)');
  assert.equal(s.present('c', 'c:1:0', undefined), true, 'c:1:0 is no longer tagged');

  assert.deepEqual(s.peerState('c', undefined), { cellKey: 'c', sets: {} }, 'cleared: the peer is told once');
  assert.equal(s.phased('c'), false);
  assert.equal(s.peerState('c', undefined), undefined);
});

test('pure: after 255 sets a new one takes the id longest out of use (finding 512)', () => {
  const s = new PhaseStreamState();
  for (let i = 0; i < MAX_TAG_SET_ID; i++) s.peerState('c', { 'c:1:0': [`K${i}`] });
  assert.equal(s.idWraps, 0);
  const r = s.peerState('c', { 'c:1:0': ['Knew'] })!;
  assert.equal(s.idWraps, 0);
  assert.deepEqual(r.sets, { Knew: 1 });
});

// ---------------------------------------------------------- interest: the phase dimension

function fakePlayer(id: number, cellKey: string | undefined, system = false): Player {
  return { id, cellKey, system, name: `p${id}` } as unknown as Player;
}

test('interest: phase groups follow join, cell change, leave and key change; inPhases visits matching players only', () => {
  const ix = new Interest();
  const keys = new Map<number, string | undefined>();
  ix.setPhaseKey((p) => keys.get(p.id));
  const a = fakePlayer(1, '0,0'); keys.set(1, 'K');
  const b = fakePlayer(2, '0,0');                 // base
  const c = fakePlayer(3, '1,0'); keys.set(3, 'K'); // neighbouring cell, key K for 0,0
  const far = fakePlayer(4, '5,5'); keys.set(4, 'K');
  const peer = fakePlayer(5, '0,1', true);
  for (const p of [a, b, c, far, peer]) ix.add(p);
  const seen = (k: string[]) => { const out: number[] = []; ix.inPhases('0,0', k, (p) => out.push(p.id)); return out.sort(); };

  assert.deepEqual(seen(['K']), [], 'an untracked cell visits nobody');
  ix.trackPhases('0,0');
  assert.deepEqual(seen(['K']), [1, 3, 5], 'K viewers near the cell (own and neighbouring) plus the near peer');
  assert.deepEqual(seen(['base']), [2, 5]);
  assert.deepEqual(seen(['K', 'base']), [1, 2, 3, 5]);
  assert.deepEqual(seen([SYSTEM_PHASE_GROUP]), [5], 'the peer once, not twice');

  // Iteration count: a K batch touches only the K group and the peer, however many base viewers stand there.
  const crowd: Player[] = [];
  for (let i = 0; i < 200; i++) { const p = fakePlayer(100 + i, '0,0'); crowd.push(p); ix.add(p); }
  ix.phaseVisits = 0;
  assert.deepEqual(seen(['K']), [1, 3, 5]);
  assert.equal(ix.phaseVisits, 3, 'no non-matching recipient is visited');

  // Cell change: far walks in, c walks out of range.
  far.cellKey = '0,0'; ix.moved(far, '0,0');
  c.cellKey = '3,0'; ix.moved(c, '3,0');
  assert.deepEqual(seen(['K']), [1, 4, 5]);
  // Leave.
  ix.remove(a);
  assert.deepEqual(seen(['K']), [4, 5]);
  // Key change: b takes K, far drops to base.
  keys.set(2, 'K'); keys.set(4, undefined);
  ix.rephase('0,0');
  assert.deepEqual(seen(['K']), [2, 5]);
  assert.equal(seen(['base']).length, 200 + 2, 'the crowd and far, plus the peer');
  ix.untrackPhases('0,0');
  assert.deepEqual(seen(['K']), []);
  ix.rephase('0,0');
  assert.equal(ix.isPhaseTracked('0,0'), false, 'rephase never starts tracking');
  for (const p of crowd) ix.remove(p);
});

test('interest: an interior is tracked by its own occupants only', () => {
  const ix = new Interest();
  ix.setPhaseKey(() => 'K');
  const inside = fakePlayer(1, 'Vault');
  const out = fakePlayer(2, '0,0');
  ix.add(inside); ix.add(out);
  ix.trackPhases('Vault');
  const ids: number[] = [];
  ix.inPhases('Vault', ['K'], (p) => ids.push(p.id));
  assert.deepEqual(ids, [1]);
});

// ---------------------------------------------------------------------------- wired

const PEER_PASS = 'peer-secret-1';
const CELL = '0,0';
const R = (i: number) => ({ __refnum: { index: i, contentFile: 0 } });
const entry = (i: number): ActorEntry => ({ ref: { index: i, contentFile: 0 }, pose: { x: 100, y: 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const TAG = 16777216;

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string, cellKey = CELL, x = 4096, y = 4096) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cellKey, x, y, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cellKey), 'arrived');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    return { c, charId: me.charId, id: me.id, name };
  };
  /** The peer re-reads the cell (as a grant or a fact change makes it); returns ActorPhaseSets.sets if any. */
  const peerResync = async (): Promise<Record<string, number> | undefined> => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ResyncRequest', { cellKey: CELL });
    await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle(50);
    const ev = peer.inbox.events.find((e) => e.name === 'ActorPhaseSets');
    return ev ? (ev.value as { sets: Record<string, number> }).sets : undefined;
  };
  return { server, peer, epoch, join, peerResync };
}

const refsIn = (c: TestClient) => c.inbox.actorBatches.flatMap((b) => b.batch.entries.map((e) => e.ref.index));

test('wired: no active phases = no ActorPhaseSets and the batch relayed byte-for-byte as before', async (t) => {
  const { peer, epoch, join, peerResync } = await world(t);
  const a = await join('Avis');
  assert.equal(await peerResync(), undefined, 'an unphased cell costs the peer no event');
  a.c.inbox.actorBatches.length = 0;
  peer.sendActorMoveBatch(epoch, [entry(1), entry(2)]);
  const got = await a.c.waitActorBatch();
  assert.equal(got.batch.epoch, epoch);
  assert.deepEqual(got.batch.entries, [entry(1), entry(2)]);
});

test('wired: phase-only actors stream to their phase only (same and neighbouring cell); events and kill credit too', async (t) => {
  const { server, peer, epoch, join, peerResync } = await world(t);
  const a = await join('Avis');                    // K: c:43 enabled for them only
  const b = await join('Brannoc');                 // base
  const c = await join('Cleo', '1,0', 9000, 4096); // K too, standing in the next cell
  const d = await join('Dren');                    // K2: c:42 dead for them
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  server.phaseFacts.set(c.charId, CELL, 'c:43:0', { t: 'enabled' });
  server.phaseFacts.set(d.charId, CELL, 'c:42:0', { t: 'dead' });
  await settle();
  const sets = await peerResync();
  assert.ok(sets, 'the peer is told the tag-set ids');
  const kOnly = Object.entries(sets!).find(([s]) => !s.includes('+') && s !== 'base');
  const kAndBase = Object.entries(sets!).find(([s]) => s.includes('base'));
  assert.ok(kOnly && kAndBase, JSON.stringify(sets));
  assert.equal(Object.keys(sets!).length, 2, JSON.stringify(sets));

  const all = [a, b, c, d];
  const reset = () => { for (const x of all) { x.c.inbox.actorBatches.length = 0; x.c.inbox.events.length = 0; } };
  reset();
  // Several frames each: the neighbouring cell is LOD-strided.
  for (let i = 0; i < 12; i++) {
    peer.sendActorMoveBatch(epoch, [entry(1)]);
    peer.sendActorMoveBatch(epoch + kOnly![1] * TAG, [entry(43)]);
    peer.sendActorMoveBatch(epoch + kAndBase![1] * TAG, [entry(42)]);
  }
  await a.c.waitUntil(() => refsIn(a.c).includes(43) && refsIn(c.c).includes(43) && refsIn(b.c).includes(42), 'tagged batches arrive');
  await settle();
  assert.ok(refsIn(a.c).includes(42) && refsIn(a.c).includes(1));
  assert.ok(!refsIn(b.c).includes(43), 'base viewer never gets the K-only actor');
  assert.ok(!refsIn(d.c).includes(43) && !refsIn(d.c).includes(42), 'K2 viewer gets neither tagged actor');
  assert.ok(refsIn(d.c).includes(1) && refsIn(b.c).includes(1), 'everyone gets the untagged batch');
  for (const x of all) for (const bt of x.c.inbox.actorBatches) assert.equal(bt.batch.epoch, epoch, 'clients only ever see the plain epoch');

  // An id the server never gave out is dropped, never relayed untagged.
  reset();
  peer.sendActorMoveBatch(epoch + 200 * TAG, [entry(43)]);
  await settle();
  for (const x of all) assert.deepEqual(refsIn(x.c), []);

  // Discrete events: an AI change about c:43 reaches A and C only.
  reset();
  peer.sendEvent('ActorAI', { ref: R(43), cellKey: CELL, epoch, combat: false });
  peer.sendEvent('ActorAI', { ref: R(1), cellKey: CELL, epoch, combat: false });
  await a.c.waitEvent('ActorAI', (v) => JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(R(1)));
  await b.c.waitEvent('ActorAI', (v) => JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(R(1)));
  await settle();
  const ai43 = (x: typeof a) => x.c.inbox.events.some((e) => e.name === 'ActorAI' && JSON.stringify((e.value as { ref: unknown }).ref) === JSON.stringify(R(43)));
  assert.equal(ai43(a), true);
  assert.equal(ai43(c), true);
  assert.equal(ai43(b), false);
  assert.equal(ai43(d), false);

  // Death and kill credit: only in-phase viewers see it and are credited.
  reset();
  const kills: number[][] = [];
  server.world.onKill = (k) => kills.push(k.witnesses);
  peer.sendEvent('ActorDeath', { ref: R(43), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'phase_guard' });
  await a.c.waitEvent('WorldKillCount');
  await settle();
  const has = (x: typeof a, n: string) => x.c.inbox.events.some((e) => e.name === n);
  assert.ok(has(a, 'ActorDeath') && has(c, 'ActorDeath'));
  assert.ok(!has(b, 'ActorDeath') && !has(d, 'ActorDeath'), 'out-of-phase viewers never see the death');
  assert.ok(!has(b, 'WorldKillCount') && !has(d, 'WorldKillCount'), 'nor get a kill count');
  assert.deepEqual(kills.at(-1)!.sort(), [a.id, c.id].sort(), 'credited witnesses: the in-phase ones');
});

test('pure (OT3-1165): a tagged ref is judged in the cell that tagged it, wherever it is reported from', () => {
  const s = new PhaseStreamState();
  assert.equal(s.judgeCell('1,0', 'c:43:0'), '1,0', 'nothing tagged: the reporting cell');
  s.peerState('0,0', { 'c:43:0': ['K'] });
  assert.equal(s.tagHome('c:43:0'), '0,0');
  assert.equal(s.judgeCell('1,0', 'c:43:0'), '0,0', 'reported from the next cell: judged at home');
  assert.equal(s.judgeCell('1,0', 'c:44:0'), '1,0', 'an untagged ref: the reporting cell');
  // OT3-1446: a relocated copy (an interior, or a far exterior) is judged where it stands.
  assert.equal(s.judgeCell("sadrith mora, fara's hole in the wall", 'c:43:0'), "sadrith mora, fara's hole in the wall", 'an interior: the reporting cell');
  assert.equal(s.judgeCell('2,0', 'c:43:0'), '2,0', 'two cells off: the reporting cell');
  assert.equal(s.judgeCell('-1,-1', 'c:43:0'), '0,0', 'the diagonal neighbour: judged at home');
  s.peerState('0,0', { 'c:44:0': ['K'] });
  assert.equal(s.tagHome('c:43:0'), undefined, 'untagged by a later state of its home');
  assert.equal(s.tagHome('c:44:0'), '0,0');
  s.peerState('0,0', undefined);
  assert.equal(s.tagHome('c:44:0'), undefined, 'the home unphased: nothing tags it');
});

test('wired (OT3-1165): an actor A\'s phase alone holds, reported from the next cell, reaches A only', async (t) => {
  const { server, peer, join, peerResync } = await world(t);
  const a = await join('Avis');                    // K: c:43 enabled for them only (duma gro-lag2 for A)
  const b = await join('Brannoc');                 // base, beside A
  const c = await join('Cleo', '1,0', 9000, 4096); // base, in the cell he wanders into
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  assert.ok(await peerResync(), 'the home cell is phased');
  peer.sendCellChange('1,0', 9000, 4096, 0);
  const g = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '1,0');
  const epoch10 = (g.value as { epoch: number }).epoch;
  for (const x of [a, b, c]) x.c.inbox.events.length = 0;
  // He stepped over the border: the peer reports him from 1,0 (unphased: nobody tags him there).
  peer.sendEvent('ActorAI', { ref: R(43), cellKey: '1,0', epoch: epoch10, combat: false });
  peer.sendEvent('ActorAI', { ref: R(1), cellKey: '1,0', epoch: epoch10, combat: false });
  await c.c.waitEvent('ActorAI', (v) => JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(R(1)));
  await b.c.waitEvent('ActorAI', (v) => JSON.stringify((v as { ref: unknown }).ref) === JSON.stringify(R(1)));
  await settle();
  const ai43 = (x: typeof a) => x.c.inbox.events.some((e) => e.name === 'ActorAI' && JSON.stringify((e.value as { ref: unknown }).ref) === JSON.stringify(R(43)));
  assert.equal(ai43(a), true, 'A, whose world holds him, still gets him');
  assert.equal(ai43(b), false, 'B (base) never gets A\'s actor from the next cell');
  assert.equal(ai43(c), false, 'nor C, standing in the cell he wandered into');
  const pl = (name: string) => server.roster.inWorld().find((p) => p.name === name)!;
  assert.equal(server.world.refPresentFor(pl('Brannoc'), '1,0', 'c:43:0'), false);
  assert.equal(server.world.refPresentFor(pl('Cleo'), '1,0', 'c:43:0'), false);
  assert.equal(server.world.refPresentFor(pl('Avis'), '1,0', 'c:43:0'), true);
  assert.equal(server.world.refPresentFor(pl('Cleo'), '1,0', 'c:1:0'), true, 'an untagged actor is everyone\'s');
  // OT3-1446: an interior is never a wanderer's: there it is a relocated copy, or its corpse,
  // and its home's tags (Brannoc's base world has it disabled there) decide nothing.
  assert.equal(server.world.refPresentFor(pl('Brannoc'), "sadrith mora, fara's hole in the wall", 'c:43:0'), true,
    'the body of a relocated copy in an interior is judged in that interior (s810: Brallion in Fara\'s)');
});

test('wired: a key change mid-cell stops and starts the tagged stream', async (t) => {
  const { server, peer, epoch, join, peerResync } = await world(t);
  const a = await join('Avis');
  const c = await join('Cleo');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  server.phaseFacts.set(c.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  const sets = (await peerResync())!;
  const id = Object.values(sets)[0]!;
  const burst = async () => {
    a.c.inbox.actorBatches.length = 0;
    peer.sendActorMoveBatch(epoch + id * TAG, [entry(43)]);
    peer.sendActorMoveBatch(epoch, [entry(1)]);
    await a.c.waitUntil(() => refsIn(a.c).includes(1), 'untagged arrives');
    await settle(100);
    return refsIn(a.c).includes(43);
  };
  assert.equal(await burst(), true);
  server.phaseFacts.clear(a.charId, CELL, 'c:43:0'); // A back to base; C still holds the phase
  await settle();
  assert.equal(await burst(), false, 'left the phase: the stream stops at once');
  assert.equal(Object.values((await peerResync())!)[0], id, 'the set keeps its id for the peer');
  assert.equal(await burst(), false);
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  assert.equal(await burst(), true, 'back in the phase: the next frame (a full pose) reaches them');
});

test('wired: dialogue, take, container and hits on an actor absent from the requester\'s phase are refused', async (t) => {
  const { server, peer, epoch, join, peerResync } = await world(t);
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  await peerResync();

  b.c.sendEvent('DialogueLock', { ref: R(43), cellKey: CELL, want: true });
  const no = await b.c.waitEvent('DialogueLockResult');
  assert.deepEqual(no.value, { ref: R(43), granted: false, reason: 'absent_in_phase' });
  a.c.sendEvent('DialogueLock', { ref: R(43), cellKey: CELL, want: true });
  const yes = await a.c.waitEvent('DialogueLockResult');
  assert.equal((yes.value as { granted: boolean }).granted, true, 'in phase: granted as before');

  b.c.sendEvent('ObjectTakeRequest', { ref: R(43), cellKey: CELL, opId: 9 });
  assert.deepEqual((await b.c.waitEvent('ObjectTakeResult')).value, { opId: 9, ok: false, reason: 'absent_in_phase' });

  b.c.sendEvent('ContainerOpRequest', { ref: R(43), cellKey: CELL, opId: 10, op: 'take', itemId: 'gold_001', n: 1 });
  const op = (await b.c.waitEvent('ContainerOpResult')).value as { ok: boolean; reason: string };
  assert.equal(op.ok, false);
  assert.equal(op.reason, 'absent_in_phase');

  // A hit on the K-only actor from the base viewer never reaches the holder; A's does.
  peer.inbox.events.length = 0;
  const hit = (who: typeof a) => who.c.sendEvent('CombatHit', {
    target: { ref: R(43), cellKey: CELL, epoch }, damage: { health: 5 }, strength: 1, sourceType: 'melee', successful: true });
  hit(b);
  hit(a);
  await peer.waitUntil(() => peer.inbox.events.some((e) => e.name === 'CombatHit'), 'hit reaches the holder');
  await settle();
  const hits = peer.inbox.events.filter((e) => e.name === 'CombatHit').map((e) => (e.value as { attackerId: number }).attackerId);
  assert.deepEqual(hits, [a.id]);

  // A human claim about the actor (here: a crime combat claim) from out of phase is dropped too.
  a.c.inbox.events.length = 0;
  b.c.sendEvent('ActorAI', { ref: R(43), cellKey: CELL, epoch, combat: b.id, crime: true });
  await settle();
  assert.equal(a.c.inbox.events.some((e) => e.name === 'ActorAI'), false);
});

test('wired (finding 1060): a character whose phase just changed is judged by their own facts until the peer is sent the new phase', async (t) => {
  const { server, join, peerResync } = await world(t);
  const a = await join('Avis'), b = await join('Brannoc');
  // B's own world has 43 dead and 45 turned on: both are tagged with the phases that have them.
  server.phaseFacts.set(b.charId, CELL, 'c:43:0', { t: 'dead' });
  server.phaseFacts.set(b.charId, CELL, 'c:45:0', { t: 'enabled' });
  await settle();
  await peerResync();
  const pa = server.roster.inWorld().find((p) => p.name === 'Avis')!;
  const sees = (i: number) => server.world.refPresentFor(pa, CELL, `c:${i}:0`);
  assert.deepEqual([43, 45].map(sees), [true, false], 'before: the base world, without what B turned on');
  // A's quest turns 44 off and 46 on. The peer has not been sent A's new phase yet.
  server.phaseFacts.set(a.charId, CELL, 'c:44:0', { t: 'disabled' });
  server.phaseFacts.set(a.charId, CELL, 'c:46:0', { t: 'enabled' });
  assert.deepEqual([43, 45, 46].map(sees), [true, false, true], 'at once: 43 stands in A\'s world as before');
  a.c.sendEvent('DialogueLock', { ref: R(43), cellKey: CELL, want: true });
  assert.deepEqual((await a.c.waitEvent('DialogueLockResult')).value, { ref: R(43), granted: true });
  await settle();
  await peerResync();
  assert.deepEqual([43, 44, 45, 46].map(sees), [true, false, false, true], 'and the same once the peer has it');
});
