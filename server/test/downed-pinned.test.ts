// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-859: A DOWNED BODY STAYS WHERE IT WENT DOWN. core/downed.ts keeps the revive spot (the
// marker; downed.lua pickPrompt and the server's range check both measure from it) at the pose
// accepted at the down. In s221 (349d6da7) A's own client then slid the body ~95 u in 4 s (its
// death animation's root motion: +86, -45, +18) and kept sending those poses, which the server
// accepted and relayed, so the body other players were shown drifted off the spot the revive is
// measured from. Now nothing moves a downed player's pose -- not the client's frames, not the
// peer's copy -- until the down ends; the frames after it are relayed again.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-859';
const SPOT = { x: 1000, y: 0, z: 0 };
const SLID = { x: SPOT.x + 86, y: SPOT.y - 45, z: SPOT.z + 18 }; // s221's drift
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Id = { id?: number };

// withPeer: the input-replay model ([limits] clientAuthority = false, the kill switch), where the
// peer's AvatarMoveBatch is the canonical pose; under the WoW model the server ignores it anyway.
async function world(t: { after(fn: () => unknown): void }, withPeer = false) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, ...(withPeer ? { clientAuthority: false } : {}) }, rules: { downed: true, respawnDelaySeconds: 0 } as never },
  });
  t.after(() => server.close());
  const peer = withPeer ? await TestClient.simPeer(server.port, PEER_PASS) : undefined;
  if (peer) t.after(() => peer.close());
  const join = async (name: string, x: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.playerId = playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', x, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as Id).id === playerId);
    return c;
  };
  const a = await join('Faller', SPOT.x);
  const b = await join('Onlooker', SPOT.x + 100);
  b.sendMove({ x: SPOT.x + 100, y: 0, z: 0 });
  return { server, peer, a, b };
}

/** Every pose of `id` the viewer was sent, oldest first. */
const posesOf = (c: TestClient, id: number) =>
  c.inbox.batches.flatMap((bt) => bt.entries.filter((e) => e.id === id).map((e) => e.pose));
const near = (p: { x: number; y: number }, q: { x: number; y: number }, d = 2) => Math.hypot(p.x - q.x, p.y - q.y) <= d;

test('the downed player\'s own frames do not move the body others are shown; after the down they do again', async (t) => {
  const { a, b } = await world(t);
  const id = a.playerId!;
  a.sendMove(SPOT);
  await b.waitBatch((bt) => bt.entries.some((e) => e.id === id && near(e.pose, SPOT)), 8000); // control: relayed
  a.sendEvent('PlayerDeath', {});
  const down = (await a.waitEvent('PlayerDowned', (v) => (v as Id).id === id, 3000)) as unknown as { value: { x: number; y: number; z: number } };
  assert.deepEqual({ x: down.value.x, y: down.value.y, z: down.value.z }, SPOT, 'the marker is the pose accepted at the down');
  b.inbox.batches.length = 0;
  // The death animation's slide, streamed the way a dead client keeps streaming its pose.
  for (let i = 1; i <= 6; i++) {
    a.sendMove({ x: SPOT.x + (SLID.x - SPOT.x) * i / 6, y: SPOT.y + (SLID.y - SPOT.y) * i / 6, z: SPOT.z + (SLID.z - SPOT.z) * i / 6 });
    await sleep(60);
  }
  // A modified client dragging the body far off: no farther either.
  a.sendMove({ x: SPOT.x + 2000, y: 0, z: 0 });
  await sleep(500);
  const moved = posesOf(b, id).filter((p) => !near(p, SPOT));
  assert.equal(moved.length, 0, `the downed body moved for the onlooker: ${JSON.stringify(moved[0])}`);

  // The down ends (give up -> respawn): A's frames rule A's pose again.
  a.sendEvent('DownedGiveUp', {});
  const res = (await a.waitEvent('PlayerResurrect', () => true, 3000)) as unknown as { value: { x?: number; y?: number; z?: number } };
  const at = { x: (res.value.x ?? SPOT.x) + 10, y: res.value.y ?? SPOT.y, z: res.value.z ?? SPOT.z };
  await sleep(300);
  a.sendMove(at);
  await b.waitBatch((bt) => bt.entries.some((e) => e.id === id && near(e.pose, at)), 8000);
});

test('the peer\'s copy of a downed player does not move the body either (OT3-859)', async (t) => {
  const { peer, a, b } = await world(t, true);
  const id = a.playerId!;
  // A drives the input tier, so the peer's AvatarMoveBatch is the canonical pose (inputauthority.test.ts).
  let inputSeq = 0;
  const inputTimer = setInterval(() => a.sendInput({ move: 0 }, ++inputSeq), 100);
  t.after(() => clearInterval(inputTimer));
  let streamed: { x: number; y: number; z: number } = SPOT;
  const streamTimer = setInterval(() => peer!.sendAvatarMoveBatch([
    { id, lastInputSeq: inputSeq, pose: { ...streamed, yaw: 1234, pitch: 128, flags: 0, animVel: 0, counter: 0 } },
  ]), 60);
  t.after(() => clearInterval(streamTimer));
  // Control: the peer's pose (its yaw marks it) is what the onlooker is sent.
  await b.waitBatch((bt) => bt.entries.some((e) => e.id === id && e.pose.yaw === 1234 && near(e.pose, SPOT)), 8000);
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerDowned', (v) => (v as Id).id === id, 3000);
  b.inbox.batches.length = 0;
  streamed = SLID; // the peer's corpse slid
  await sleep(700);
  const moved = posesOf(b, id).filter((p) => !near(p, SPOT));
  assert.equal(moved.length, 0, `the peer slid the downed body for the onlooker: ${JSON.stringify(moved[0])}`);
});

// Finding 371: a player downed mid-air (levitating, or mid-jump off a ledge) is dead in the engine,
// so the body falls (World::isFlying is false for the dead) -- but the pin above kept the pose and
// the revive spot where the down was taken, in the air. A bleed-out or a give-up then respawned
// them there ("where you fell", no shrine visited): no levitation after a death, so they fell
// and died again from the fall; and a reviver standing by the body on the ground measured a dz
// of the whole fall to the spot. A straight drop of the body now follows it down; the slide
// (any x/y drift) and a rise stay refused.
test('a body downed mid-air falls to the ground: the respawn is not in the air (finding 371)', async (t) => {
  const { a, b } = await world(t);
  const id = a.playerId!;
  const AIR = { x: SPOT.x, y: SPOT.y, z: 1500 };
  const GROUND = 120;
  a.sendMove(AIR);
  await b.waitBatch((bt) => bt.entries.some((e) => e.id === id && near(e.pose, AIR) && Math.abs(e.pose.z - AIR.z) < 2), 8000);
  a.sendEvent('PlayerDeath', {});
  await a.waitEvent('PlayerDowned', (v) => (v as Id).id === id, 3000);
  // The fall, streamed by the dead client, then a rise and a slide (both refused).
  for (let i = 1; i <= 6; i++) {
    a.sendMove({ x: AIR.x, y: AIR.y, z: AIR.z - (AIR.z - GROUND) * i / 6 });
    await sleep(60);
  }
  a.sendMove({ x: AIR.x, y: AIR.y, z: 900 }); // up again: refused
  a.sendMove({ x: AIR.x + 400, y: AIR.y, z: 0 }); // a slide sideways: refused, z too
  await sleep(400);
  a.sendEvent('DownedGiveUp', {});
  const res = (await a.waitEvent('PlayerResurrect', () => true, 3000)) as unknown as { value: { x?: number; y?: number; z?: number } };
  assert.equal(res.value.x, AIR.x, 'no slide');
  assert.ok(res.value.z !== undefined && Math.abs(res.value.z - GROUND) <= 2, `respawned at z=${res.value.z}, not on the ground (${GROUND}) under the body`);
});
