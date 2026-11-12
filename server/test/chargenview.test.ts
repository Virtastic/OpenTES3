// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: CHARGEN IS A PRIVATE VIEW, NOT A PRIVATE CELL.
//
// Seyda Neen (-2,-9) is where every new character walks out of the prison ship, and where
// returning players stand. The old sanctuary refused (and evicted) the sim peer from any cell a
// player in creation stood in, so whenever anyone was creating a character the starting town
// was simulated by nobody, for everyone in it -- and a character parked unfinished froze it
// indefinitely. Now the CELL stays the peer's, and the creating player alone runs its own copy:
// never told the cell has a holder (so its client never puppets the opening's actors), never
// sent the actor stream or actor events, and none of its actor claims reach the shared world.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { isChargenArea } from '../src/core/movement';
import type { ActorEntry } from '../src/proto/movement';

const PASS = 'peer-secret-cv';
const CELL = '-2,-9';
const NPC_REF = { __refnum: { index: 300, contentFile: 0 } };
const ENTRY: ActorEntry = {
  ref: { index: 300, contentFile: 0 },
  pose: { x: 10, y: 20, z: 30, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const inCell = (v: unknown) => (v as { cellKey?: string }).cellKey === CELL;

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', inCell, 5000);
  const epoch = (grant.value as { epoch: number }).epoch;
  const veteran = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('ActorAuthorityInfo', inCell, 5000);
    return c;
  };
  // A provisional characterId = a character that has not finished creation (connection.ts).
  const newbie = async (name: string, hex: string, cell = CELL) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.register(name, 'hunter22', { characterId: 'c' + hex.repeat(12) });
    await c.waitJson('SessionWelcome');
    c.sendJson({ t: 'SessionReady' });
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), 'arrived');
    assert.equal(server.roster.inWorld().find((p) => p.name === name)?.inChargen, true, `${name} is in creation`);
    return c;
  };
  // A fence: an event the server answers in order, so everything sent before it was handled.
  const fence = async (c: TestClient, tag: string) => {
    c.sendEvent('ChatSend', { text: tag });
    await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === tag);
  };
  return { server, peer, epoch, veteran, newbie, fence };
}

test('a player in chargen in Seyda Neen: the peer keeps the cell, the veteran gets the stream, the newbie runs its own', async (t) => {
  const { server, peer, epoch, veteran, newbie, fence } = await world(t);
  const y = await veteran('Veteran');
  const x = await newbie('Newbie', 'ab');
  await sleep(300);
  assert.equal(server.world.holderOf(CELL), peer.playerId, 'the newbie did not evict the peer');
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAuthorityRevoke').length, 0, 'no revoke');
  assert.equal(x.inbox.events.filter((e) => e.name.startsWith('ActorAuthority')).length, 0,
    'the newbie is never told there is a holder (its client would puppet the opening over)');

  peer.sendActorMoveBatch(epoch, [ENTRY]);
  const got = await y.waitActorBatch();
  assert.equal(got.batch.entries[0]!.ref.index, 300, 'the veteran sees the peer\'s NPCs');
  await fence(x, 'xfence1');
  assert.equal(x.inbox.actorBatches.length, 0, 'the newbie gets no peer actor frames');

  // The newbie's escort/dialogue claims are about its private copy: none reach the peer.
  peer.inbox.events.length = 0;
  x.sendEvent('ActorAI', { ref: NPC_REF, cellKey: CELL, epoch: 0, travel: { x: -15000, y: -70000, z: 3 } });
  x.sendEvent('ActorAI', { ref: NPC_REF, cellKey: CELL, epoch: 0, follow: server.roster.inWorld().find((p) => p.name === 'Newbie')!.id });
  x.sendEvent('ActorAI', { ref: NPC_REF, cellKey: CELL, epoch: 0, position: { x: 1, y: 2, z: 3 } });
  await fence(x, 'xfence2');
  await sleep(200);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'no chargen claim moved the shared NPC');
  assert.equal(y.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'nor reached the veteran');

  // A chargen script's PlaceAtPC spawns into the newbie's own engine, not into everyone's town.
  x.sendEvent('ObjectSpawnRequest', { tempId: 77, recordId: 'chargen boat guard', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
  await x.waitEvent('QuestSpawn', (v) => (v as { recordId?: string }).recordId === 'chargen boat guard', 3000);
  await sleep(200);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'QuestSpawn').length, 0, 'the peer was not asked to spawn it');

  // The veteran's own claims still reach the peer: a chargen player changes nothing for others.
  y.sendEvent('ActorAI', { ref: NPC_REF, cellKey: CELL, epoch: 0, travel: { x: -15000, y: -70000, z: 6 } }); // inside -2,-9
  await peer.waitEvent('ActorAI', (v) => (v as { travel?: unknown }).travel !== undefined, 3000);
});

test('two new characters at once: neither sees the other\'s scripted actors move, in the exterior or the census office', async (t) => {
  const { server, peer, epoch, newbie, fence } = await world(t);
  const x = await newbie('NewbieOne', 'cd');
  const z = await newbie('NewbieTwo', 'ef');
  assert.equal(server.world.holderOf(CELL), peer.playerId, 'two creators still leave the town with the peer');
  peer.sendActorMoveBatch(epoch, [ENTRY]);
  x.sendEvent('ActorAI', { ref: NPC_REF, cellKey: CELL, epoch: 0, travel: { x: -15000, y: -70000, z: 3 } });
  await fence(x, 'cv-x');
  await fence(z, 'cv-z');
  await sleep(200);
  assert.equal(z.inbox.actorBatches.length + x.inbox.actorBatches.length, 0, 'no peer frames into either private view');
  assert.equal(z.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'one creator\'s escort did not walk the other\'s');

  const OFFICE = 'Seyda Neen, Census and Excise Office';
  for (const c of [x, z]) c.sendCellChange(OFFICE, 0, 0, 0);
  await x.waitUntil(() => server.roster.inWorld().filter((p) => p.cellKey === OFFICE).length === 2, 'both in the office');
  assert.equal(server.world.holderOf(OFFICE), undefined, 'the chargen room is nobody\'s');
  z.sendEvent('ActorAI', { ref: NPC_REF, cellKey: OFFICE, epoch: 0, travel: { x: 1, y: 2, z: 3 } }); // Socucius walks for Z
  z.sendEvent('ActorAI', { ref: NPC_REF, cellKey: OFFICE, epoch: 0, position: { x: 1, y: 2, z: 3 } });
  await fence(z, 'cv-z2');
  await fence(x, 'cv-x2');
  await sleep(200);
  assert.equal(x.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'Z\'s Socucius did not move on X\'s screen');
});

test('finishing chargen joins the shared view: told the holder, then streamed', async (t) => {
  const { server, peer, epoch, newbie, fence } = await world(t);
  const x = await newbie('Finisher', 'a1');
  x.sendEvent('ChargenComplete', {});
  const info = await x.waitEvent('ActorAuthorityInfo', inCell, 5000);
  assert.equal((info.value as { holderId?: number }).holderId, peer.playerId);
  assert.equal(server.roster.inWorld().find((p) => p.name === 'Finisher')?.inChargen, false);
  const cur = server.world.epochOf(CELL) ?? epoch;
  peer.sendActorMoveBatch(cur, [ENTRY]);
  const got = await x.waitActorBatch();
  assert.equal(got.batch.entries[0]!.ref.index, 300, 'a finished character sees the peer\'s NPCs');
  await fence(x, 'done');
});

test('a character parked in chargen holds no rule over the shared cell', async (t) => {
  const { server, peer, newbie } = await world(t);
  await newbie('Parker', 'b2');
  // The peer's anchor pass and later cell changes never evict or skip the cell for the parker.
  peer.sendCellChange('-3,-9', 0, 0, 0);
  await sleep(200);
  peer.sendCellChange(CELL, 0, 0, 0);
  await sleep(400);
  assert.equal(server.world.holderOf(CELL), peer.playerId, 'the peer re-takes and keeps the town');
  // And what being in creation explains (a scripted same-cell jump) is bounded to the opening's
  // own ground: parked elsewhere, the character is judged like anyone.
  assert.equal(isChargenArea(CELL), true);
  assert.equal(isChargenArea('-3,-10'), true);
  assert.equal(isChargenArea('Imperial Prison Ship'), true);
  assert.equal(isChargenArea('-2,-6'), false);
  assert.equal(isChargenArea('Balmora, Council Club'), false);
  assert.equal(isChargenArea(undefined), false);
});
