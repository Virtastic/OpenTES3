// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1479: THE DUEL OF TWO OTHERS IN THE ARENA (HR_CowardDisgrace 50). vivecArenaScript brings Rothis Nethan and
// Brethas Deras into the pit from two other houses and sets the one on the other. Their deaths are filed where each of them lives,
// so a kept fight that asked for them in the pit never saw one of them dead.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as PIT, type Body, type Friend, type GroupWorld } from './partygroup';

const ROTHIS = 50, BRETHAS = 51, FAR = '6,6', PASS = 2300, Q = 'hr_cowarddisgrace', RING = 'vivecarenascript';
const ID: Record<number, string> = { [ROTHIS]: 'rothis nethan', [BRETHAS]: 'brethas deras' };
const HOME: Record<number, string> = { [ROTHIS]: 'vivec, the flowers of gold', [BRETHAS]: 'vivec, elven nations cornerclub' };
const key = (i: number) => `c:${i}:0`, live = (i: number) => `c:${i}:1`;
const kill = [{ quest: Q, index: 70, from: 10 }];
const world = (t: TestContext, again?: string): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } },
  { ...Object.fromEntries([ROTHIS, BRETHAS].map((i) => [HOME[i]!, { [key(i)]: { id: ID[i]!, stages: [`${Q}:50`, `${Q}:70`], ops: ['move', 'disable'] } }])),
    [PIT]: Object.fromEntries([ROTHIS, BRETHAS].map((i) => [key(i), { id: ID[i]!, stages: [`${Q}:50`], ops: ['move', 'startcombat'], home: HOME[i]! }])) },
  { 'script-classes.json': { [RING]: { run: 'client', why: ['reads-player', 'story-global'], attachedTo: ['common_ring_01_arena'],
      analysis: { journalRead: [Q], refWrites: ['positioncell', 'startcombat'], fights: Object.values(ID) } } },
    'actor-homes.json': Object.fromEntries([ROTHIS, BRETHAS].map((i) => [HOME[i]!, { [key(i)]: 1 }])),
    'phase-ref-effects.json': { targets: {}, stages: {} },
    'story-kills.json': { [ID[ROTHIS]!]: kill, [ID[BRETHAS]!]: kill },
    'phase-quests.json': { [Q]: { stages: [10, 50, 70, 100, 200] } } }, again);

const fights = (peer: GroupWorld['peer']): Body[] => eventsOf(peer, 'ScriptOrder').filter((e) => e['kind'] === 'combat' && (e['args'] as Body)['target'] === ID[BRETHAS]);
const fact = (w: GroupWorld, f: Friend, i: number) => w.server.playerStore.getCached(f.charId)?.facts?.[HOME[i]!]?.[live(i)];
const dead = (w: GroupWorld, f: Friend) => [ROTHIS, BRETHAS].map((i) => fact(w, f, i)?.t === 'dead');
const phase = (w: GroupWorld, f: Friend) => w.server.world.playerPhaseKey?.(f.charId, PIT) as string;
/** The ring, on somebody's first frame in the pit: both are brought, and Rothis is set on Brethas. */
async function ring(w: GroupWorld, f: Friend): Promise<void> {
  for (const i of [ROTHIS, BRETHAS]) f.c.sendEvent('ScriptEffect', { ref: contentRef(i), cellKey: HOME[i]!, kind: 'move', args: { x: i === ROTHIS ? 840 : -840, y: 1, z: -325, rotZ: 0, destCellKey: PIT }, script: RING } as never);
  await until(() => [ROTHIS, BRETHAS].every((i) => fact(w, f, i)?.t === 'moved'), `${f.name}'s duellists stand in the pit`);
  w.peer.sendEvent('ResyncRequest', { cellKey: PIT }); // as the simulator does: it puts up their copies
  await settle(300);
  f.c.sendEvent('ScriptEffect', { ref: contentRef(ROTHIS), cellKey: PIT, kind: 'combat', args: { on: true, target: ID[BRETHAS], order: true }, script: RING } as never);
}
async function challenger(w: GroupWorld, name: string): Promise<Friend> {
  const f = await w.join(name);
  f.c.sendEvent('JournalEntry', { questId: Q, index: 50 });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[Q] === 50, `${name} has the duel`);
  return f;
}
async function duel(w: GroupWorld, f: Friend): Promise<void> {
  const n = fights(w.peer).length;
  await ring(w, f);
  await until(() => fights(w.peer).length === n + 1, `${f.name}'s duel begins`);
}
let deaths = 0;
const falls = (w: GroupWorld, f: Friend, i: number) => w.peer.sendEvent('ActorDeath', { ref: contentRef(i), cellKey: PIT, epoch: w.epoch, vphase: phase(w, f), deathNo: ++deaths, killedRecordId: ID[i]! } as never);

test('finding 1479: a reload of the page in the pit: the duel goes on, and ends once', async (t) => {
  const w = await world(t), a = await challenger(w, 'Avis');
  await duel(w, a);
  a.c.close();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Avis'), 'they are gone');
  const back = await w.join('Avis', true);
  await until(() => fights(w.peer).length === 2, 'Rothis is told again');
  falls(w, back, BRETHAS);
  await until(() => dead(w, back)[1] === true, 'the duel has its end');
});

test('finding 1479: one of two friends steps out and the duel ends meanwhile: theirs is still to come', async (t) => {
  const w = await world(t), a = await challenger(w, 'Avis'), b = await challenger(w, 'Brannoc');
  w.party(a, b);
  await duel(w, a);
  await ring(w, b);
  await settle(PASS);
  const at = phase(w, b);
  await w.walk(a, FAR);
  w.peer.sendEvent('ActorDeath', { ref: contentRef(BRETHAS), cellKey: PIT, epoch: w.epoch, vphase: at, deathNo: ++deaths, killedRecordId: ID[BRETHAS]! } as never);
  await until(() => dead(w, b)[1] === true, 'who stayed has the end');
  await settle(300);
  assert.deepEqual(dead(w, a), [false, false], 'who was out would have a dead man and no stage: the ring brings nobody any more');
});

test('finding 1479: the last blow falls while nobody is in the pit: on their return the duel is fought again, and counts', async (t) => {
  const w = await world(t), a = await challenger(w, 'Avis');
  await duel(w, a);
  const at = phase(w, a);
  await w.walk(a, FAR);
  w.peer.sendEvent('ActorDeath', { ref: contentRef(BRETHAS), cellKey: PIT, epoch: w.epoch, vphase: at, deathNo: ++deaths, killedRecordId: ID[BRETHAS]! } as never);
  await settle(PASS);
  assert.deepEqual(dead(w, a), [false, false], 'a dead man and no stage: the ring would bring nobody any more');
  const n = fights(w.peer).length;
  await w.walk(a, PIT);
  await ring(w, a);
  await until(() => fights(w.peer).length > n, 'Rothis is set on him again');
  await settle(PASS * 2);
  falls(w, a, BRETHAS);
  await until(() => dead(w, a)[1] === true, 'the duel has its end');
});

test('finding 1479: the duel is over: nothing of it is kept, and a stranger has their own', async (t) => {
  const w = await world(t), a = await challenger(w, 'Avis'), b = await challenger(w, 'Brannoc');
  await duel(w, a);
  await settle(PASS);
  falls(w, a, BRETHAS);
  await until(() => dead(w, a)[1] === true, 'their duel has its end');
  await settle(PASS * 2);
  assert.equal(w.server.playerStore.getCached(a.charId)?.calledOut, undefined, 'the dead are filed where they live, not in the pit: the fight was kept');
  assert.deepEqual(dead(w, b), [false, false], 'nothing of it is the stranger\'s');
  await duel(w, b);
  await settle(PASS);
  falls(w, b, ROTHIS);
  await until(() => dead(w, b)[0] === true, 'the stranger\'s duel has its end');
  await settle(300);
  assert.deepEqual([dead(w, a), dead(w, b)], [[false, true], [true, false]], 'each has their own end');
});
