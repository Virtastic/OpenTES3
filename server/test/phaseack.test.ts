// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-829: a viewer whose phase the holder has not applied yet gets none of the cell's actor
// frames. s660 on 780a3d98: A killed Vivec privately, relogged; A's peer key had been released
// while A was away (the cell went back to unphased on the peer), and A's new client got one
// batch of the living Vivec before the peer processed the cell state that held A's phase.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';
import type { ActorEntry } from '../src/proto/movement';

const PEER_PASS = 'peer-secret-1';
const CELL = '0,0';
const TAG = 16777216;
const entry = (i: number): ActorEntry => ({ ref: { index: i, contentFile: 0 }, pose: { x: 100, y: 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const refsIn = (c: TestClient) => c.inbox.actorBatches.flatMap((b) => b.batch.entries.map((e) => e.ref.index));
type Sets = { cellKey: string; sets: Record<string, number>; gen?: number };
const phaseSets = (peer: TestClient) => peer.inbox.events.filter((e) => e.name === 'ActorPhaseSets' && (e.value as Sets).cellKey === CELL).map((e) => e.value as Sets);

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
  const arrive = async (c: TestClient, name: string) => {
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return server.roster.inWorld().find((p) => p.name === name)!;
  };
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    const me = await arrive(c, name);
    return { c, charId: me.charId, name };
  };
  /** The peer re-reads the cell (as a grant or a budget change makes it); returns its ActorPhaseSets. */
  const peerResync = async (): Promise<Sets | undefined> => {
    peer.inbox.events.length = 0;
    peer.sendEvent('ResyncRequest', { cellKey: CELL });
    await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle(50);
    return phaseSets(peer).at(-1);
  };
  return { server, peer, epoch, join, arrive, peerResync };
}

test('a relogged character gets no actor frame of a cell until the peer has applied their phase', async (t) => {
  const { server, peer, epoch, join, arrive, peerResync } = await world(t);
  const a = await join('Avis');    // will hold c:42 dead (Vivec, for A)
  const b = await join('Brannoc'); // base: c:42 alive
  server.phaseFacts.set(a.charId, CELL, 'c:42:0', { t: 'dead' });
  await settle();
  assert.ok(Object.keys((await peerResync())?.sets ?? {}).length > 0, 'the cell is phased on the peer');

  // A logs off: nobody holds A's key any more, the budget releases it and the peer gets the cell
  // back unphased (the 2 s peer pass).
  a.c.close();
  await b.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Avis'), 'A left');
  await settle(2_500);
  assert.equal(Object.keys((await peerResync())?.sets ?? { x: 1 }).length, 0, 'A gone: the cell is unphased again');

  // A comes back. The peer gets the cell state with A's phase but has not processed it yet.
  peer.ackPhaseSets = false;
  const a2 = await TestClient.connect(server.port);
  t.after(() => a2.close());
  await a2.joinExisting('Avis');
  // A test account logging in again is put in creation (no finished sheet on file); the relogged
  // retail character is past it, and a character in creation is never streamed actors at all.
  (await arrive(a2, 'Avis')).inChargen = false;
  await settle();
  const sent = (await peerResync())!;
  assert.ok(sent && Object.keys(sent.sets).length > 0, 'A back: the peer is sent A\'s phase');

  // What the peer streams meanwhile was simulated without A's phase: Vivec untagged.
  a2.inbox.actorBatches.length = 0;
  b.c.inbox.actorBatches.length = 0;
  for (let i = 0; i < 4; i++) peer.sendActorMoveBatch(epoch, [entry(42), entry(1)]);
  await b.c.waitUntil(() => refsIn(b.c).includes(42), 'B (base) still gets Vivec');
  await settle();
  assert.ok(!refsIn(a2).includes(42), `A got a frame of the Vivec A killed before the peer applied A's phase: ${JSON.stringify(refsIn(a2))}`);

  // The peer applies it (actors.lua echoes gen): from now on the tagged stream decides.
  assert.equal(typeof sent.gen, 'number', 'ActorPhaseSets carries the gen the peer echoes');
  const last = phaseSets(peer).at(-1)!; // any later re-send (the 2 s pass) carries a newer gen
  peer.sendEvent('ActorPhaseSetsApplied', { cellKey: CELL, gen: last.gen! });
  await settle(100);
  const baseId = sent.sets['base'];
  assert.ok(baseId, JSON.stringify(sent.sets));
  a2.inbox.actorBatches.length = 0;
  peer.sendActorMoveBatch(epoch + baseId * TAG, [entry(42)]);
  peer.sendActorMoveBatch(epoch, [entry(1)]);
  await a2.waitUntil(() => refsIn(a2).includes(1), 'A gets the untagged actors once the peer holds A\'s phase');
  await settle();
  assert.ok(!refsIn(a2).includes(42), 'and never the base-only Vivec');
});

test('a peer that never acknowledges is trusted after the fallback (an older build stalls nobody)', async (t) => {
  const was = WorldState.PHASE_ACK_FALLBACK_MS;
  WorldState.PHASE_ACK_FALLBACK_MS = 300;
  t.after(() => { WorldState.PHASE_ACK_FALLBACK_MS = was; });
  const { server, peer, epoch, join, peerResync } = await world(t);
  peer.ackPhaseSets = false;
  const a = await join('Avis');
  server.phaseFacts.set(a.charId, CELL, 'c:43:0', { t: 'enabled' });
  await settle();
  assert.ok(Object.keys((await peerResync())?.sets ?? {}).length > 0, 'phased');
  a.c.inbox.actorBatches.length = 0;
  peer.sendActorMoveBatch(epoch, [entry(1)]);
  await settle();
  assert.deepEqual(refsIn(a.c), [], 'held while the peer may still be on the old phases');
  await settle(400);
  peer.sendActorMoveBatch(epoch, [entry(1)]);
  await a.c.waitUntil(() => refsIn(a.c).includes(1), 'released after the fallback');
});

test('finding 459: a wait somebody left behind days ago is not this viewer\'s wait', async (t) => {
  // A phase key is a hash of the facts, so the same key comes back whenever somebody holds those facts
  // again. Live: waitedMs 451593536, 262519868 and 714113608, each "timed out" on the viewer's first frame.
  const was = [WorldState.PHASE_ACK_FALLBACK_MS, WorldState.PHASE_WAIT_STALE_MS] as const;
  WorldState.PHASE_ACK_FALLBACK_MS = 1_500;
  WorldState.PHASE_WAIT_STALE_MS = 2_000;
  t.after(() => { [WorldState.PHASE_ACK_FALLBACK_MS, WorldState.PHASE_WAIT_STALE_MS] = was; });
  const { server, peer, epoch, join, arrive, peerResync } = await world(t);
  peer.ackPhaseSets = false;
  const a = await join('Avis');
  const b = await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:42:0', { t: 'dead' });
  await settle();
  await peerResync();
  a.c.inbox.actorBatches.length = 0;
  peer.sendActorMoveBatch(epoch, [entry(42)]);
  await settle();
  assert.deepEqual(refsIn(a.c), [], 'control: held on the first visit');
  a.c.close(); // gone before the peer answered: the wait stays behind
  await b.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Avis'), 'A left');
  await settle(2_500);

  const a2 = await TestClient.connect(server.port);
  t.after(() => a2.close());
  await a2.joinExisting('Avis');
  (await arrive(a2, 'Avis')).inChargen = false;
  await settle();
  await peerResync();
  a2.inbox.actorBatches.length = 0;
  b.c.inbox.actorBatches.length = 0;
  for (let i = 0; i < 3; i++) peer.sendActorMoveBatch(epoch, [entry(42)]);
  await b.c.waitUntil(() => refsIn(b.c).includes(42), 'B (base) still gets the actor');
  await settle();
  assert.deepEqual(refsIn(a2), [], 'A was sent the actor A killed, before the peer applied A\'s phase');
  // ...and a holder that never answers still stalls nobody.
  await settle(1_600);
  peer.sendActorMoveBatch(epoch, [entry(1)]);
  await a2.waitUntil(() => refsIn(a2).includes(1), 'released after the fallback');
});

// OT3-1063 finding 447 (live, three times: waitedMs of 3, 5 and 8 DAYS): a wait that began on an earlier
// visit and was never acknowledged (the player left first) was still counted from then, so on the
// next visit the fallback let the holder's old-phase batches through at once.
for (const letGo of [false, true]) test(`a wait left over from an earlier visit does not end the wait of this one (${letGo ? 'the peer let the cell go between' : 'the peer kept the cell'})`, async (t) => {
  const was = WorldState.PHASE_ACK_FALLBACK_MS;
  WorldState.PHASE_ACK_FALLBACK_MS = 600;
  t.after(() => { WorldState.PHASE_ACK_FALLBACK_MS = was; });
  const { server, peer, epoch, join, arrive, peerResync } = await world(t);
  peer.ackPhaseSets = false;
  const a = await join('Avis');
  if (!letGo) await join('Brannoc');
  server.phaseFacts.set(a.charId, CELL, 'c:44:0', { t: 'dead' });
  await settle();
  await peerResync();
  peer.sendActorMoveBatch(epoch, [entry(44)]); // the wait begins
  await settle(100);
  a.c.close(); // A is off again before the peer applied the phase
  if (letGo) {
    await settle();
    peer.sendCellChange('50,50', 0, 0, 0);
    await settle(1_000);
  } else {
    await settle(2_500); // the peer pass releases A's key
    await peerResync();
  }

  const a2 = await TestClient.connect(server.port);
  t.after(() => a2.close());
  await a2.joinExisting('Avis');
  (await arrive(a2, 'Avis')).inChargen = false;
  await settle(50);
  let now = epoch;
  if (letGo) {
    peer.inbox.events.length = 0;
    peer.sendCellChange(CELL, 4096, 4096, 0);
    now = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { epoch: number }).epoch;
  }
  await peerResync();
  a2.inbox.actorBatches.length = 0;
  peer.sendActorMoveBatch(now, [entry(44)]);
  await settle(100);
  assert.deepEqual(refsIn(a2), [], 'the NPC A killed is not shown alive while the peer catches up');
});
