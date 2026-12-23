// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1757): A FRIEND'S PAGE CLAIMS THE PET TOO. A rat bought from Rerlas Mon is born following "the player", and on the
// page of a friend who sees it (finding 744) that is the friend. The claim was refused as a forged one, with a mark against them. And two more marks an honest page got for
// creatures that are not its player's: a talk with a follower who has just left by the door, and a crime many people saw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL as CELL, type Body, type GroupWorld } from './partygroup';

const RAT = { tempId: 0, actor: true, recordId: 'rat_pack_rerlas', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };

test('finding 1757: a friend whose page builds the pet is no cheat, and the pet stays its owner\'s', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Corvane');
  const marks: string[] = [];
  (w.server.world as unknown as { moderationNote: (account: string, kind: string) => void }).moderationNote = (account, kind) => { marks.push(`${account}:${kind}`); };
  w.party(b, a);
  await settle(300);
  a.c.sendEvent('ObjectSpawnRequest', RAT);
  await w.peer.waitEvent('QuestSpawn');
  w.peer.sendEvent('ObjectSpawnRequest', { ...RAT, tempId: 7, forId: a.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 7)).value as { netId: number }).netId;
  const leader = () => w.server.world['followedBy'].get(`n:${net}`)?.charId;
  a.c.sendEvent('ActorAI', { cellKey: CELL, net, follow: a.id });
  await until(() => leader() === a.charId, 'it follows its buyer', 3000);
  await settle(200);
  b.c.inbox.events.length = 0; // the party's own lines
  b.c.sendEvent('ActorAI', { cellKey: CELL, net, follow: b.id });
  await until(() => eventsOf(b.c, 'ScriptOrderRefused').some((e) => e['net'] === net), 'the friend\'s page takes the follow off its copy', 3000);
  assert.deepEqual(marks, [], 'no mark against the friend');
  assert.equal(leader(), a.charId);
  assert.equal(eventsOf(b.c, 'ChatMessage').length, 0, 'nothing is said');
  // Somebody who does not see it gets nothing by claiming it, and a claim on an ordinary NPC without a talk is marked as ever.
  c.c.sendEvent('ActorAI', { cellKey: CELL, net, follow: c.id });
  c.c.sendEvent('ActorAI', { cellKey: CELL, ref: contentRef(50), follow: c.id });
  await until(() => marks.length > 0, 'a forged claim is marked as ever', 3000);
  assert.deepEqual(marks, [`${c.me.accountKey}:follow_claim`]);
  assert.equal(leader(), a.charId);
});

/** The marks the world leaves from now on. */
function marksOf(w: GroupWorld): string[] {
  const marks: string[] = [];
  (w.server.world as unknown as { moderationNote: (account: string, kind: string) => void }).moderationNote = (_account, kind) => { marks.push(kind); };
  return marks;
}

test('finding 1757: a talk with a friend\'s follower who has just gone through the door is no false claim', async (t) => {
  const w = await groupWorld(t), ROOM = 'balmora, guild of mages', KEY = 'c:77:1';
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  const marks = marksOf(w);
  w.peer.sendActorMoveBatch(w.epoch, [{ ref: { index: 77, contentFile: 1 }, pose: { x: 10, y: 10, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } }]);
  await until(() => w.server.world.actorStreamedIn(CELL, KEY), 'the follower stands on the street', 3000);
  await w.walk(a, ROOM);
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(77), toCellKey: ROOM, x: 1, y: 2, z: 3 });
  await until(() => w.server.world.actorStreamedIn(ROOM, KEY), 'and goes in with its leader', 3000);
  const asks = async (): Promise<unknown> => {
    b.c.inbox.events.length = 0;
    b.c.sendEvent('DialogueLock', { ref: contentRef(77), cellKey: CELL, want: true });
    return ((await b.c.waitEvent('DialogueLockResult')).value as Body)['granted'];
  };
  assert.equal(await asks(), false, 'it is not there any more');
  assert.deepEqual(marks, [], 'the page had not heard yet');
  const left = (w.server.world as unknown as { actorLeft: Map<string, { at: number }> }).actorLeft.get(KEY)!;
  left.at -= 60_000;
  assert.equal(await asks(), false);
  assert.deepEqual(marks, ['ref_cell'], 'a minute later it is a claim no page makes');
});

test('finding 1757: a theft seen by eight is no mark, and the scripts\' moves keep their own allowance', async (t) => {
  const w = await groupWorld(t), a = await w.join('Avis'), marks = marksOf(w);
  w.peer.inbox.events.length = 0;
  for (let i = 0; i < 8; i++) a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: contentRef(60 + i), combat: a.id, crime: true });
  const came = () => eventsOf(w.peer, 'ActorAI').filter((e) => e['combat'] === a.id).length;
  await until(() => came() >= 5, 'witnesses come', 3000);
  await settle(200);
  assert.equal(came(), 5, 'as many as before');
  assert.deepEqual(marks, []);
  a.c.sendEvent('ScriptEffect', { ref: contentRef(80), cellKey: CELL, kind: 'move', args: { x: 0, y: 0, z: 0 }, script: 'somescript' });
  a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: contentRef(80), position: { x: 1, y: 0, z: 0 } });
  await until(() => eventsOf(w.peer, 'ActorAI').some((e) => e['position'] !== undefined), 'a script\'s move right after the theft still counts', 3000);
  assert.deepEqual(marks, []);
});
