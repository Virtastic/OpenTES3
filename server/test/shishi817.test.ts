// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 817: the skull at Shishi lowers a slab off a trapdoor, once: the sim peer's skull remembers it. The
// slab's place was forgotten as soon as the room stood empty, so the next to come found it shut, and the skull dead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, settle, contentRef, eventsOf, type Friend } from './partygroup';

const ROOM = 'shishi', SLAB = 478965;

test('finding 817: a slab one party moved is where they left it for the next, after the room stood empty', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const slab = (f: Friend) => eventsOf(f.c, 'ObjectPose').map((e) => e['z']);
  w.peer.sendCellChange(ROOM, 0, 0, 0);
  await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === ROOM);
  await w.walk(a, ROOM);
  w.peer.sendEvent('ObjectPose', { ref: contentRef(SLAB), cellKey: ROOM, x: 1424, y: 2912, z: -1403, rotX: 0, rotY: 0, rotZ: 4.71, script: 'shishi_door' });
  await a.c.waitUntil(() => slab(a).length > 0, 'the slab goes down for Avis');
  // Everybody leaves, and the sim peer with them; Brannoc comes a while later.
  await w.walk(a, '0,0');
  w.peer.sendCellChange('0,0', 4096, 4096, 0);
  await settle(300);
  assert.equal(w.server.roster.inWorld().filter((p) => p.cellKey === ROOM).length, 0, 'the room is empty');
  w.peer.inbox.events.length = 0;
  w.peer.sendCellChange(ROOM, 0, 0, 0);
  await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === ROOM);
  await w.walk(b, ROOM);
  await settle(400);
  assert.deepEqual(slab(b), [-1403], 'and it is down for Brannoc');
});

test('finding 817: a sim peer that dials again says where its slab is: whoever is there or comes later has it, once', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const slab = (f: Friend) => eventsOf(f.c, 'ObjectPose').map((e) => e['z']);
  const down = { ref: contentRef(SLAB), cellKey: ROOM, x: 1424, y: 2912, z: -1403, rotX: 0, rotY: 0, rotZ: 4.71, script: 'shishi_door' };
  const holds = async (peer: TestClient) => {
    peer.sendCellChange(ROOM, 0, 0, 0);
    await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === ROOM);
    peer.sendEvent('ObjectPose', down); // scriptfx.lua sayAgain, at every grant
  };
  await holds(w.peer);
  await w.walk(a, ROOM);
  await a.c.waitUntil(() => slab(a).length > 0, 'the slab is down for Avis');
  w.peer.sendEvent('ObjectPose', down);
  await settle(300);
  assert.deepEqual(slab(a), [-1403], 'what everybody there knows is not said again');
  // The line drops. Brannoc comes while nobody holds the room.
  w.peer.close();
  await a.c.waitUntil(() => w.server.roster.inWorld().every((p) => p.system !== true), 'the sim peer is gone');
  await w.walk(b, ROOM);
  const again = await TestClient.simPeer(w.server.port, 'peer-secret-1', 'simpeer-again');
  t.after(() => again.close());
  await holds(again);
  await b.c.waitUntil(() => slab(b).length > 0, 'the slab is down for Brannoc');
  const c = await w.join('Cyra');
  await w.walk(c, ROOM);
  await c.c.waitUntil(() => slab(c).length > 0, 'and for Cyra, who comes later');
});
