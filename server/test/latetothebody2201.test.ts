// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2201: THE LEADER CAME IN AND THE DEAD MAN STOOD UP. Avis leads and their page is slow at the door. Brannoc is through first and
// kills somebody. When Avis arrives, Brannoc's world becomes Avis's, in which that man lives: he rose before Brannoc's eyes, and the open body
// was gone with what was on it. He is now dead for Avis too for as long as they stay (a lent death, finding 1180).
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, contentRef, groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40', HALL = 'balmora, a house';
type T = Parameters<typeof groupWorld>[0];
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[X];
const risen = (f: Friend) => eventsOf(f.c, 'ObjectEnabled').filter((e) => e['enabled'] === true || e['revive'] === true);
const LOOT = [{ id: 'iron dagger', n: 1 }, { id: 'gold_001', n: 100 }];
let ops = 0;
const open = async (f: Friend) => {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  await settle(300);
  return ((eventsOf(f.c, 'ContainerState').pop()?.['items'] ?? []) as { id: string; n: number }[]).map((i) => i.id);
};
const take = async (f: Friend, itemId: string) => {
  const opId = ++ops;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId, op: 'take', itemId, n: 1 });
  await until(() => eventsOf(f.c, 'ContainerOpResult').some((r) => r['opId'] === opId), 'answered');
  return eventsOf(f.c, 'ContainerOpResult').find((r) => r['opId'] === opId)!['ok'];
};
/** Avis leads and is at the door of the place; Brannoc has killed X there meanwhile. */
const killedFirst = async (t: T, tables: Record<string, unknown> = {}, before?: (w: GroupWorld, a: Friend, b: Friend) => Promise<void>) => {
  const w = await groupWorld(t, {}, undefined, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await before?.(w, a, b);
  await w.walk(a, HALL);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === b.charId, 'Brannoc is in a world of their own');
  w.blow(b, 50);
  await until(() => w.server.forks.size === 1, 'the fight');
  const phase = w.server.forks.all()[0]!.phase;
  w.copyDies(phase, 50, b);
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: phase, contents: LOOT });
  await until(() => w.server.forks.size === 0 && fact(w, b)?.t === 'dead', 'he is dead');
  await settle();
  return { w, a, b };
};
const arrives = async (w: GroupWorld, a: Friend, b: Friend) => {
  b.c.inbox.events.length = 0;
  await w.walk(a, CELL);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === a.charId, 'both are in the leader\'s world');
  await settle(300);
};

test('2201: the leader comes in while the friend searches the body: he stays down, and the rest can be taken', async (t) => {
  const { w, a, b } = await killedFirst(t);
  assert.deepEqual(await open(b), LOOT.map((i) => i.id));
  await arrives(w, a, b);
  assert.deepEqual(risen(b), [], 'nobody stands up');
  assert.equal(await take(b, 'iron dagger'), true);
  assert.deepEqual(await open(b), ['gold_001'], 'and it can be opened again');
  assert.deepEqual(await open(a), [], 'the body is not the leader\'s to search');
  await settle(2_500); // the 2 s pass
  assert.equal(fact(w, a)?.t, 'dead', 'dead for the leader as long as they stay');
  await w.walk(a, FAR);
  await until(() => fact(w, a) === undefined, 'it was not their kill: he lives for them');
  assert.equal(w.server.playerStore.getCached(a.charId)?.kills?.['townsman'], undefined);
  assert.equal(fact(w, b)?.t, 'dead');
});

test('2201: a leader whose own quest still asks for that death finds him alive, as before', async (t) => {
  const tables = { 'story-kills.json': { townsman: [{ quest: 'fg_kill', index: 100, source: 't' }] }, 'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
    'phase-quests.json': { fg_kill: { name: 'k', kind: 'faction', stages: [10, 100], branches: [100] } } };
  const { w, a, b } = await killedFirst(t, tables, async (_w, leader) => { leader.c.sendEvent('JournalEntry', { questId: 'fg_kill', index: 10 }); await settle(); });
  await arrives(w, a, b);
  assert.equal(fact(w, a), undefined);
});

test('2201: a stranger who comes in, and a leader who comes minutes later, see him alive', async (t) => {
  const { w, a, b } = await killedFirst(t);
  const s = await w.join('Stranger');
  await settle(2_500);
  assert.equal(fact(w, s), undefined);
  w.server.recentKills.age(10 * 60_000);
  await arrives(w, a, b);
  assert.equal(fact(w, a), undefined);
});
for (const [what, third] of [['the leader has still to talk to him', false], ['a third friend has still to kill him', true]] as const) test(`2201: not lent while ${what}`, async (t) => {
  const kills = { 'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} }, 'phase-quests.json': { fg_kill: { name: 'k', kind: 'faction', stages: [10, 100], branches: [100] } },
    ...(third ? { 'story-kills.json': { townsman: [{ quest: 'fg_kill', index: 100, source: 't' }] } } : { 'story-talk.json': { townsman: [['fg_kill', 10, 100]] } }) };
  const w = await groupWorld(t, {}, undefined, kills);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cael');
  w.party(a, b, c);
  (third ? c : a).c.sendEvent('JournalEntry', { questId: 'fg_kill', index: 10 }); await settle();
  await w.walk(a, HALL); await w.walk(c, HALL);
  await until(() => w.server.partyPhase.worldOf(b.me, CELL) === b.charId, 'own world');
  w.blow(b, 50); await until(() => w.server.forks.size === 1, 'fight');
  const phase = w.server.forks.all()[0]!.phase; w.copyDies(phase, 50, b);
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, vphase: phase, contents: [] });
  await until(() => w.server.forks.size === 0 && w.server.world.viewerFacts?.(b.charId, CELL)?.[X]?.t === 'dead', 'dead'); await settle();
  await w.walk(a, CELL); await w.walk(c, CELL); await settle(2_500);
  const f = (x: Friend) => w.server.world.viewerFacts?.(x.charId, CELL)?.[X]?.t ?? 'stands';
  assert.equal(f(a), 'stands');
});
