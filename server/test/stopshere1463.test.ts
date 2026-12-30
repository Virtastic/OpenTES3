// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// WHERE AN NPC STANDS WHEN A WALK IN ONE CELL ENDS, AND WHERE THE NEXT ONE BEGINS.
// OT3-3451 (finding 1463): Hroldar (CO_9a) leads the player to a second place in the cell he comes from. Told to stop there he was
// back at his start: only a walk that ended in another cell left him where it ended.
// OT3-3444 (finding 2461): Rolf, whom the quest had set down and then sent on a walk in one cell, began to follow from where he had been set down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import type { Fact } from '../src/phase/facts';

const X = 'c:50:1', FAR = '6,6', SWEEPS = 2600;
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
type Pos = { x: number; y: number; z: number };
const POST = { x: 1000, y: 1000, z: 64 }, HALT = { x: 5000, y: 3600, z: 128 };
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend): Fact | undefined => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const near = (at: Pos | undefined, want: Pos, what: string): void => {
  assert.ok(at, `${what}: a place`);
  assert.ok(Math.hypot(at.x - want.x, at.y - want.y, at.z - want.z) < 8, `${what}: at ${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}, not ${want.x},${want.y},${want.z}`);
};
const placeOf = (f: Fact | undefined): Pos | undefined => (f?.t === 'moved' ? { x: f.pos[0], y: f.pos[1], z: f.pos[2] } : undefined);
/** The simulator's stream says where the one copy stands (a second of it: the server reads one frame in twenty). */
async function streams(w: GroupWorld, at: Pos): Promise<void> {
  const tag = w.server.world['phaseStream'].setIdOf(CELL, X, live(w)[0]!.phase);
  assert.ok(tag, 'the copy streams under its own tag');
  const epoch = w.server.world['authority'].currentEpoch(CELL)! + tag * 2 ** 24;
  for (let i = 0; i < 21; i++) w.peer.sendActorMoveBatch(epoch, [{ ref: { index: 50, contentFile: 1 }, pose: { ...at, yaw: 16384, pitch: 128, flags: 0, animVel: 0, counter: 0 } }]);
  await settle(SWEEPS);
}
const sets = (w: GroupWorld, f: Friend, at: Pos): void => {
  w.server.world.peerHolds = () => true; // the test's simulator sends no anchors, and a cell nobody holds is told of no copy
  assert.equal(w.server.phaseFacts.set(f.charId, CELL, X, { t: 'moved', cell: CELL, pos: [at.x, at.y, at.z], rot: [0, 0, 0], here: true }), true);
};

test('finding 1463: told to stop in the cell he comes from, he stays where he was led to, and goes on from there', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await streams(w, POST);
  await streams(w, HALT);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
  near(placeOf(own(w, a)), HALT, 'on record');
  await until(() => live(w).some((v) => v.kind === 'rest'), 'his copy stands there');
  assert.equal(live(w).length, 1);
  near(live(w)[0]!.pose, HALT, 'the copy');
  assert.equal(live(w)[0]!.phase, w.server.world.avatarPhaseKey(a.me, CELL), 'it is the one Avis sees');
  assert.equal(own(w, b), undefined, 'for a stranger he is at his post');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await until(() => live(w).some((v) => v.follow === a.id), 'and comes along again');
  near(live(w)[0]!.pose, HALT, 'from there');
});

test('finding 1463: told to stop before he has left his post, he is the one everybody meets', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await streams(w, POST);
  await streams(w, { ...POST, x: POST.x + 20 });
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
  assert.equal(own(w, a), undefined);
  await until(() => live(w).length === 0, 'no copy is kept');
});

test('finding 1463: a friend who only walked along has him back at his post once they leave', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['pilgrimage:10', 'pilgrimage:20'] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  a.c.sendEvent('JournalEntry', { questId: 'pilgrimage', index: 10 });
  await until(() => w.server.playerStore.getCached(a.charId)?.journal?.['pilgrimage'] === 10, 'the quest is Avis\'s');
  w.server.playerStore.update(b.charId, (d) => { delete d.journal; }); // no credit: this friend has no such quest
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await streams(w, POST);
  await streams(w, HALT);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
  near(placeOf(own(w, b)), HALT, 'Brannoc stands beside them and sees him there');
  await w.walk(b, FAR);
  await until(() => own(w, b) === undefined, 'home again for Brannoc', 8000);
  near(placeOf(own(w, a)), HALT, 'and still there for Avis');
});

test('finding 2461: set down by a quest and sent on in the same cell, he follows from where he is by now', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  sets(w, a, POST);
  await until(() => live(w).some((v) => v.kind === 'rest'), 'his copy');
  near(live(w)[0]!.pose, POST, 'set down');
  await streams(w, HALT); // his walk
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await until(() => live(w).some((v) => v.follow === a.id), 'he follows');
  near(live(w)[0]!.pose, HALT, 'he starts');
});

test('finding 2461: a new placing by the quest is the word again', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  sets(w, a, POST);
  await until(() => live(w).some((v) => v.kind === 'rest'), 'his copy');
  await streams(w, HALT);
  const AGAIN = { x: 7000, y: 700, z: 0 };
  sets(w, a, AGAIN);
  await until(() => live(w).length === 1 && Math.abs((live(w)[0]!.pose?.x ?? 0) - AGAIN.x) < 8, 'set down anew');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await until(() => live(w).some((v) => v.follow === a.id), 'he follows');
  near(live(w)[0]!.pose, AGAIN, 'he starts');
});
