// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 014: A FOLLOWER JUST THROUGH A DOOR IS NOT "STREAMED IN ANOTHER CELL". The
// reach checks (refClaim for a talk, an activation or a script local; actorElsewhere for a blow)
// read the holder's actor stream, sampled one batch in twenty and kept ten minutes, cleared early
// only when a cell empties. A follower who went through a door with its player stayed streamed in
// the cell it left while a friend stood there, and nowhere else until the new cell's next sample:
// a talk with it (a companion share) or a blow on it in the room it now stands in was refused and
// noted for moderation. The holder's ActorCellChange now moves the entry at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const FOLLOWER = { __refnum: { index: 77, contentFile: 0 } };
const KEY = 'c:77:0';
const ROOM = "Seyda Neen, Arrille's Tradehouse";
// Actor events apply in the world queue: poll (up to 2 s) rather than guess a fence.
async function until(ok: () => boolean): Promise<boolean> {
  for (let i = 0; i < 40; i++) { if (ok()) return true; await new Promise((r) => setTimeout(r, 50)); }
  return ok();
}

test('a follower through a door: the reach checks find it in the room it entered, not the street it left', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } as never,
  });
  t.after(() => server.close());
  const human = async (name: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, playerId };
  };
  // Bob stays outside (so the street never empties); Alice has gone in with her follower.
  await human('Bob', '-2,-9');
  const { playerId: aliceId } = await human('Alice', ROOM);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('-2,-9', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '-2,-9')).value as { epoch: number }).epoch;

  // The holder streams the follower on the street (the first batch of a cell is sampled).
  peer.sendActorMoveBatch(epoch, [{ ref: { index: 77, contentFile: 0 },
    pose: { x: 10, y: 10, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);
  const world = server.world;
  assert.equal(await until(() => world.actorStreamedIn('-2,-9', KEY)), true, 'the follower is streamed on the street');

  // It follows Alice through the door: the holder says so before the room's first sample.
  peer.sendEvent('ActorCellChange', { cellKey: '-2,-9', epoch, ref: FOLLOWER, toCellKey: ROOM, x: 1, y: 2, z: 3 });
  // The relay to the room is the sign the event applied (the old code relayed it too).
  await until(() => false === world.actorStreamedElsewhere(ROOM, KEY));

  const alice = server.roster.get(aliceId)!;
  assert.equal(world.actorStreamedElsewhere(ROOM, KEY), false,
    'a blow on the follower in the room it stands in is not "target actor is in another cell"');
  assert.equal(world.refClaim(alice, 'DialogueLock', ROOM, { kind: 'ref', key: KEY } as never, 'touch'), undefined,
    'talking to the follower in the room is not refused as "actor streamed in another cell"');
  assert.equal(world.actorStreamedIn(ROOM, KEY), true, 'the follower is where the holder put it');
  assert.equal(world.actorStreamedIn('-2,-9', KEY), false, 'and no longer on the street');
  // A claim that it still stands on the street, from someone in the room, is still a contradiction.
  assert.equal(world.refClaim(alice, 'DialogueLock', '-2,-9', { kind: 'ref', key: KEY } as never, 'touch'), 'elsewhere');
});

test('a holder moving an actor into a cell nobody stands in records nothing there (no key left behind forever)', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } as never,
  });
  t.after(() => server.close());
  const bob = await TestClient.connect(server.port);
  t.after(() => bob.close());
  await bob.joinAsNew('Bob');
  await bob.waitEvent('PlayerList');
  bob.sendCellChange('-2,-9', 0, 0, 0);
  await bob.waitEvent('PlayerCellChange');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('-2,-9', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '-2,-9')).value as { epoch: number }).epoch;
  peer.sendActorMoveBatch(epoch, [{ ref: { index: 77, contentFile: 0 },
    pose: { x: 10, y: 10, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);
  assert.equal(await until(() => server.world.actorStreamedIn('-2,-9', KEY)), true);
  peer.sendEvent('ActorCellChange', { cellKey: '-2,-9', epoch, ref: FOLLOWER, toCellKey: 'Nowhere, Empty Room', x: 1, y: 2, z: 3 });
  assert.equal(await until(() => !server.world.actorStreamedIn('-2,-9', KEY)), true, 'it left the street all the same');
  assert.equal(server.world.actorStreamedIn('Nowhere, Empty Room', KEY), false);
  assert.equal(server.world.actorStreamedElsewhere('Nowhere, Empty Room', KEY), false);
});

// Finding 020: an escort's phase COPY (a variant, OT3-271) walked through the door with its player.
// The holder's ActorCellChange for a copy names the original + vphase and took the variant path,
// which never told the reach bookkeeping: the copy was "streamed in another cell" (the original's
// entry on the street, under the same key) until the room's first sample, which waits for the
// re-home and the room's tag set. The copy is found in the room at once, and the original, still
// on the street in everyone else's world, keeps its entry there.
test('an escort\'s phase copy through a door: found in the room at once, the original still on the street', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } as never,
  });
  t.after(() => server.close());
  const human = async (name: string, cell: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, playerId };
  };
  const { playerId: bobId } = await human('Bob', '-2,-9');
  const { playerId: aliceId } = await human('Alice', ROOM);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('-2,-9', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '-2,-9')).value as { epoch: number }).epoch;
  peer.sendActorMoveBatch(epoch, [{ ref: { index: 77, contentFile: 0 },
    pose: { x: 10, y: 10, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);
  const world = server.world;
  assert.equal(await until(() => world.actorStreamedIn('-2,-9', KEY)), true, 'the original is streamed on the street');
  assert.equal(world.variants.request('-2,-9', KEY, 'alice-escort').ok, true);

  peer.sendEvent('ActorCellChange', { cellKey: '-2,-9', epoch, ref: FOLLOWER, vphase: 'alice-escort', toCellKey: ROOM, x: 1, y: 2, z: 3 });
  await until(() => world.actorStreamedIn(ROOM, KEY));

  const alice = server.roster.get(aliceId)!, bob = server.roster.get(bobId)!;
  assert.equal(world.actorStreamedElsewhere(ROOM, KEY), false, 'a blow on the copy in the room is not "in another cell"');
  assert.equal(world.refClaim(alice, 'DialogueLock', ROOM, { kind: 'ref', key: KEY } as never, 'touch'), undefined,
    'talking to the copy in the room is not refused as "actor streamed in another cell"');
  assert.equal(world.actorStreamedIn('-2,-9', KEY), true, 'the original keeps its entry on the street');
  assert.equal(world.refClaim(bob, 'DialogueLock', '-2,-9', { kind: 'ref', key: KEY } as never, 'touch'), undefined,
    'talking to the original on the street is still fine');
});
