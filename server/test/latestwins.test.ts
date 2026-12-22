// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Latest-state-wins outbound (connection.ts sendBinaryFrame): a client that is behind holds at
// most one pending frame per lossy stream, folded by entity, and gets it once it drains.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { Connection, mergeLossy } from '../src/net/connection';
import { metrics } from '../src/metrics';
import { RELAY_MIN_MS, acceptPeerPose } from '../src/core/movement';
import type { Player } from '../src/core/players';
import { packEnvelope, unpackEnvelope, MSG_ACTOR_MOVE_BATCH, MSG_PLAYER_MOVE_BATCH } from '../src/proto/envelope';
import { packActorMoveBatch, unpackActorMoveBatch, packMoveBatch, unpackMoveBatch, type ActorEntry, type PlayerPose } from '../src/proto/movement';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-lw';
const pose = (x: number): PlayerPose => ({ x, y: 0, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 });
const actor = (index: number, x: number): ActorEntry => ({ ref: { index, contentFile: 0 }, pose: pose(x) });

test('mergeLossy keeps every entity, newest pose wins, newer envelope', () => {
  const older = packEnvelope(MSG_ACTOR_MOVE_BATCH, 10, packActorMoveBatch(7, [actor(1, 1), actor(2, 2)]));
  const newer = packEnvelope(MSG_ACTOR_MOVE_BATCH, 12, packActorMoveBatch(7, [actor(2, 20), actor(3, 30)]));
  const env = unpackEnvelope(mergeLossy(older, newer));
  assert.equal(env.seq, 12);
  const b = unpackActorMoveBatch(env.payload);
  assert.equal(b.epoch, 7);
  const byIndex = new Map(b.entries.map((e) => [e.ref.index, e.pose.x]));
  assert.deepEqual([...byIndex].sort(), [[1, 1], [2, 20], [3, 30]]);

  const pOld = packEnvelope(MSG_PLAYER_MOVE_BATCH, 1, packMoveBatch([{ id: 5, pose: pose(5) }]));
  const pNew = packEnvelope(MSG_PLAYER_MOVE_BATCH, 2, packMoveBatch([{ id: 6, pose: pose(6) }]));
  const ids = unpackMoveBatch(unpackEnvelope(mergeLossy(pOld, pNew)).payload).map((e) => e.id).sort();
  assert.deepEqual(ids, [5, 6]);
  // Nothing to add: the newer frame itself, not a copy.
  assert.equal(mergeLossy(pNew, pNew), pNew);
});

test('a stalled reader gets one merged frame per stream once it drains', async (t) => {
  const server = await startServer({ requireGameData: false,
    dataDir: tmpDataDir(),
    port: 0,
    host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000 }, server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  let stalled = 0;
  Connection.bufferedAmountReader = (conn) => (conn.player?.name === 'lw_bob' ? stalled : undefined);
  t.after(() => { Connection.bufferedAmountReader = undefined; });

  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'lw_peer');
  const bob = await TestClient.connect(server.port);
  await bob.joinAsNew('lw_bob');
  await bob.waitEvent('PlayerList');
  peer.sendCellChange('93,93', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  bob.sendCellChange('93,93', 0, 0, 0);
  await bob.waitEvent('ActorAuthorityInfo');

  stalled = 300_000; // over the soft limit: nothing lossy goes out
  // A cell chunked into two batches, each sent twice: the second chunk must not erase the first.
  peer.sendActorMoveBatch(epoch, [actor(1, 1), actor(2, 1)]);
  peer.sendActorMoveBatch(epoch, [actor(3, 1)]);
  peer.sendActorMoveBatch(epoch, [actor(1, 2), actor(2, 2)]);
  peer.sendActorMoveBatch(epoch, [actor(3, 2)]);
  // Reliable traffic is not held behind the lossy streams.
  peer.sendJson({ t: 'SessionPing', clientTime: 1 });
  await peer.waitJson('SessionPong');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bob.inbox.actorBatches.length, 0, 'lossy frames went out over the soft limit');

  stalled = 0;
  const got = await bob.waitActorBatch();
  const xs = new Map(got.batch.entries.map((e) => [e.ref.index, e.pose.x]));
  assert.deepEqual([...xs].sort(), [[1, 2], [2, 2], [3, 2]], 'one frame, every actor, newest pose');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bob.inbox.actorBatches.length, 0, 'more than one pending frame was queued');
  assert.equal(bob.isClosed, false);

  peer.close();
  bob.close();
  await Promise.all([peer.closed, bob.closed]);
});

test('a hidden tab is idle: streams held to the newest frame, no BACKLOG, avatar stands still', async (t) => {
  const server = await startServer({ requireGameData: false,
    dataDir: tmpDataDir(),
    port: 0,
    host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000 }, server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  let stalled = 0;
  Connection.bufferedAmountReader = (conn) => (conn.player?.name === 'hid_bob' ? stalled : undefined);
  t.after(() => { Connection.bufferedAmountReader = undefined; });

  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'hid_peer');
  const bob = await TestClient.connect(server.port);
  const { playerId: bobId } = await bob.joinAsNew('hid_bob');
  await bob.waitEvent('PlayerList');
  const carol = await TestClient.connect(server.port);
  await carol.joinAsNew('hid_carol');
  await carol.waitEvent('PlayerList');
  peer.sendCellChange('94,94', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
  for (const c of [bob, carol]) {
    c.sendCellChange('94,94', 0, 0, 0);
    await c.waitEvent('ActorAuthorityInfo');
  }
  bob.sendMove({ x: 10, y: 0, z: 0, flags: 1, animVel: 120 });
  await carol.waitBatch((b) => b.entries.some((e) => e.id === bobId && e.pose.animVel === 120));
  // Past the cell-entry grace, so the hard ceiling would bite on a visible tab.
  await new Promise((r) => setTimeout(r, 2100));

  carol.inbox.batches.length = 0; // the join-time pose had animVel 0 too
  bob.sendEvent('ClientVisibility', { hidden: true });
  // Observers see the avatar stop: same spot, motion cleared.
  const idle = await carol.waitBatch((b) => b.entries.some((e) => e.id === bobId && e.pose.animVel === 0));
  const e = idle.entries.find((x) => x.id === bobId)!;
  assert.equal(e.pose.x, 10);
  assert.equal(e.pose.flags & 1, 0, 'still running in place');

  bob.inbox.actorBatches.length = 0;
  stalled = 1_048_577; // past maxBufferedBytesHard: a visible tab would be kicked
  for (let i = 0; i < 5; i++) peer.sendActorMoveBatch(epoch, [actor(1, i)]);
  await carol.waitActorBatch((b) => b.batch.entries[0]!.pose.x === 4);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bob.isClosed, false, 'a hidden tab was kicked with BACKLOG');
  assert.equal(bob.inbox.actorBatches.length, 0, 'lossy frames went to a hidden tab');

  stalled = 0;
  bob.sendEvent('ClientVisibility', { hidden: false });
  const got = await bob.waitActorBatch();
  assert.equal(got.batch.entries[0]!.pose.x, 4, 'shown: the newest state');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(bob.inbox.actorBatches.length, 0, 'more than the newest frame was queued');

  for (const c of [peer, bob, carol]) c.close();
  await Promise.all([peer.closed, bob.closed, carol.closed]);
});

test('OT3-725: mergeLossy tallies superseded and lost entries, and carries a superseded jump', () => {
  const mv = (seq: number, ids: number[], x: number, flags = 0) =>
    packEnvelope(MSG_PLAYER_MOVE_BATCH, seq, packMoveBatch(ids.map((id) => ({ id, pose: { ...pose(x), flags } }))));
  // Different players: nothing superseded, nothing lost.
  let tally = { superseded: 0, lost: 0 };
  mergeLossy(mv(1, [5], 1), mv(2, [6], 2), tally);
  assert.deepEqual(tally, { superseded: 0, lost: 0 });
  // Same player: superseded (latest wins), not lost; the jump edge of the older pose survives
  // on the newer one, and the shared newer frame is not written.
  tally = { superseded: 0, lost: 0 };
  const newer = mv(4, [5], 9, 1);
  const merged = unpackMoveBatch(unpackEnvelope(mergeLossy(mv(3, [5], 1, 4), newer, tally)).payload);
  assert.deepEqual(tally, { superseded: 1, lost: 0 });
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.pose.x, 9);
  assert.equal(merged[0]!.pose.flags, 1 | 4, 'the superseded jump was dropped');
  assert.equal(unpackMoveBatch(unpackEnvelope(newer).payload)[0]!.pose.flags, 1, 'the shared newer frame was written');
  // Over the 255 cap: the older entries that do not fit are the loss.
  tally = { superseded: 0, lost: 0 };
  const full = Array.from({ length: 255 }, (_, i) => i + 1);
  const capped = unpackMoveBatch(unpackEnvelope(mergeLossy(mv(5, [300, 301, 1], 1), mv(6, full, 2), tally)).payload);
  assert.deepEqual(tally, { superseded: 1, lost: 2 });
  assert.equal(capped.length, 255);
});

// Finding 675: since finding 577 the byte that is the walk ratio says the take-off speed in the pose of a jump, and
// since finding 570 bits 6-7 say which attack while the use bit is set. A carried edge without its byte made
// a running friend's ratio (1.5) a take-off speed of 3072 u/s on a slow watcher's screen.
test('finding 675: a jump or a blow carried onto a newer pose brings what belongs to it', () => {
  const frame = (seq: number, flags: number, animVel: number) =>
    packEnvelope(MSG_PLAYER_MOVE_BATCH, seq, packMoveBatch([{ id: 5, pose: { ...pose(seq), flags, animVel } }]));
  const merged = (a: Buffer, b: Buffer) => unpackMoveBatch(unpackEnvelope(mergeLossy(a, b)).payload)[0]!.pose;
  const jump = merged(frame(1, 1 | 4, 27), frame(2, 1, 192));
  assert.deepEqual([jump.x, jump.flags, jump.animVel], [2, 1 | 4, 27], 'the jump lost its take-off speed');
  const again = merged(frame(1, 1 | 4, 27), frame(2, 1 | 4, 50));
  assert.equal(again.animVel, 50, 'a newer jump has its own speed');
  const run = merged(frame(1, 1, 27), frame(2, 1, 192));
  assert.equal(run.animVel, 192, 'no jump: the newest walk ratio');
  const blow = merged(frame(1, 8 | 128, 0), frame(2, 1, 192));
  assert.deepEqual([blow.flags, blow.animVel], [1 | 8 | 128, 192], 'the blow lost its kind');
  const both = merged(frame(1, 8 | 128, 0), frame(2, 8 | 64, 0));
  assert.equal(both.flags, 8 | 64, 'a newer blow keeps its own kind');
});

test('finding 675: the peer\'s pose of a jump carried over a tick keeps its byte too', () => {
  const p = { pose: { ...pose(1), flags: 4, animVel: 27 }, poseVersion: 2, poseSentVersion: 1 } as unknown as Player;
  acceptPeerPose(p, { ...pose(2), flags: 1, animVel: 192 });
  assert.deepEqual([p.pose!.flags, p.pose!.animVel], [1 | 4, 27]);
  p.poseSentVersion = p.poseVersion;
  acceptPeerPose(p, { ...pose(3), flags: 1, animVel: 192 });
  assert.deepEqual([p.pose!.flags, p.pose!.animVel], [1, 192]);
});

test('OT3-725: a slow near watcher of a busy cell loses no pose and ends at every mover\'s latest one', async (t) => {
  // The iso24 soak's shape: a cell of near watchers under relayCrowdThreshold (12), so every
  // accepted pose is relayed on arrival as a one-entry frame per watcher (movement.ts relayNow).
  // A watcher whose socket is behind folds those frames into one pending frame per stream. That
  // used to count one backpressure drop per fold (2.2-2.7 % of move frames) although a fold of
  // different players keeps them all and a newer pose of the same player replaces an older one.
  const server = await startServer({ requireGameData: false,
    dataDir: tmpDataDir(),
    port: 0,
    host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 200, loginPerMinPerIp: 10_000, clientAuthority: false } },
  });
  t.after(() => server.close());
  let stalled = 0;
  Connection.bufferedAmountReader = (conn) => (conn.player?.name === 'slow_rx' ? stalled : undefined);
  t.after(() => { Connection.bufferedAmountReader = undefined; });

  const CELL = '95,95';
  const rx = await TestClient.connect(server.port);
  await rx.joinAsNew('slow_rx');
  await rx.waitEvent('PlayerList');
  rx.sendCellChange(CELL, 0, 0, 0);
  await rx.waitEvent('PlayerCellChange');
  rx.sendMove({ x: 0, y: 0, z: 0 });
  const movers: { c: TestClient; id: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const c = await TestClient.connect(server.port);
    const { playerId } = await c.joinAsNew(`mover_${i}`);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    movers.push({ c, id: playerId });
  }
  const at = (i: number, step: number) => ({ x: 50 + i * 20 + step, y: 100, z: 0, flags: 1, animVel: 100 });
  for (let i = 0; i < movers.length; i++) movers[i]!.c.sendMove(at(i, 0));
  // Every mover is in rx's view (first sightings go out on the tick) before the stall begins.
  const sighted = new Set<number>();
  while (sighted.size < movers.length) {
    const b = await rx.waitBatch();
    for (const e of b.entries) sighted.add(e.id);
  }

  // OT3-747: no wall-clock windows. A step ends only when the server has handled every mover's
  // pose (a SessionPing after the move on the same socket: its pong proves the move landed), so
  // the stall phase is a count of STEPS the server saw, not of milliseconds a loaded machine may
  // stretch. The 50 ms pause keeps each step at least RELAY_MIN_MS after the last, so every pose
  // is relayed on arrival (relayNow) and three of them per mover fold while rx is behind.
  const dropped0 = metrics.backpressureDropped.get({ kind: 'move' }) ?? 0;
  const coalesced0 = metrics.lossyCoalesced.get({ kind: 'move' }) ?? 0;
  const frames0 = (metrics.moveBatchFrames.get({}) ?? 0) + (metrics.moveRelayNow.get({}) ?? 0);
  const STEPS = 30;
  for (let step = 1; step <= STEPS; step++) {
    // A slow reader: behind the soft limit for 3 steps of every 6.
    stalled = step % 6 < 3 ? 300_000 : 0;
    for (let i = 0; i < movers.length; i++) movers[i]!.c.sendMove(at(i, step));
    for (const m of movers) m.c.sendJson({ t: 'SessionPing', clientTime: step });
    await Promise.all(movers.map((m) => m.c.waitJson('SessionPong')));
    await new Promise((r) => setTimeout(r, RELAY_MIN_MS));
  }
  stalled = 0;

  // The receiver ends at each mover's latest pose (arrival order; the newest frame wins).
  // Bounded generously: on an idle machine this returns within a tick or two.
  const last = new Map<number, number>();
  let seen = 0;
  await rx.waitUntil(() => {
    const bs = rx.inbox.batches;
    for (; seen < bs.length; seen++) for (const e of bs[seen]!.entries) last.set(e.id, e.pose.x);
    return movers.every((m, i) => last.get(m.id) === at(i, STEPS).x);
  }, 'every mover\'s latest pose at rx', 30_000).catch(() => {
    assert.fail(`rx is stale: ${movers.map((m, i) => `${m.id}:${last.get(m.id)}/${at(i, STEPS).x}`).join(' ')}`);
  });

  const dropped = (metrics.backpressureDropped.get({ kind: 'move' }) ?? 0) - dropped0;
  const coalesced = (metrics.lossyCoalesced.get({ kind: 'move' }) ?? 0) - coalesced0;
  // Every move frame sent: the tick's batches plus the on-arrival relays (with every pose relayed,
  // the tick may have nothing left to send, which is what OT3-747's 'no move batch frames' was).
  const frames = (metrics.moveBatchFrames.get({}) ?? 0) + (metrics.moveRelayNow.get({}) ?? 0) - frames0;
  assert.ok(coalesced > 0, 'the receiver was never behind: the test proves nothing');
  assert.ok(frames > 0, 'no move frames sent');
  assert.ok(dropped / frames < 0.02, `backpressure move drops ${dropped} of ${frames} frames`);
  assert.equal(dropped, 0, 'a pose was lost although every fold kept every player');
  assert.equal(rx.isClosed, false);

  for (const m of movers) m.c.close();
  rx.close();
  await Promise.all([rx.closed, ...movers.map((m) => m.c.closed)]);
});
