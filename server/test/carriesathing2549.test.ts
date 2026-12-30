// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2549: HE CARRIED A THING, SO MY FRIEND'S KILL WAS MINE AS WELL. Avis takes the deed from his body for her quest; Brannoc, who
// stands by, still has to speak with him for another. Any unfinished quest the two shared made the death his too, only because of the deed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40', WHO = 'duke', DEED = 'land deed';
const quest = { name: 'q', kind: 'side', stages: [10, 50, 100], branches: [100] };
const TABLES = {
  'content-table.json': { storyActors: {}, questCarriers: { [WHO]: [DEED] } },
  'story-talk.json': { [WHO]: [['council', 5, 49]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { council: quest, stronghold: quest, main: quest },
};
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
const kills = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.kills?.[WHO] ?? 0;
const deeds = (f: Friend) => eventsOf(f.c, 'AdminGive').filter((v) => v['recordId'] === DEED).length;
const journal = async (w: GroupWorld, f: Friend, questId: string, index: number): Promise<void> => {
  f.c.sendEvent('JournalEntry', { questId, index });
  await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[questId] === index, `${f.name}: ${questId} ${index}`);
};
let deathNo = 0;
async function kill(w: GroupWorld, who: Friend): Promise<void> {
  w.awake(who);
  w.blow(who, 50, WHO);
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: ++deathNo, killerPlayerId: who.id, killedRecordId: WHO, hitters: [who.id] });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}
const friends = async (t: Parameters<typeof groupWorld>[0], council: number) => {
  const w = await groupWorld(t, {}, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  for (const f of [a, b]) await journal(w, f, 'main', 10); // the quest they have in common, which has nothing to do with him
  await journal(w, a, 'stronghold', 10);
  if (council) await journal(w, b, 'council', council);
  return { w, a, b };
};

test('2549: he lives on for the friend whose own quest still needs his word, and the friend can have the deed by a fight of their own', async (t) => {
  const { w, a, b } = await friends(t, 10);
  await kill(w, a);
  assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], 'Brannoc sees the body as long as he stays (finding 1180)');
  assert.deepEqual([kills(w, a), kills(w, b)], [1, 0]);
  await until(() => deeds(a) === 1, 'the deed is the killer\'s');
  assert.equal(deeds(b), 0);
  w.server.social.partyLeave(b.me.accountKey);
  await w.walk(b, FAR);
  await until(() => own(w, b) === undefined, 'he stands in Brannoc\'s own world');
  assert.equal(own(w, a), 'dead', 'and in Avis\'s he does not');
  await w.walk(b, CELL);
  await kill(w, b);
  await until(() => deeds(b) === 1, 'and has the deed for him too');
  assert.deepEqual([kills(w, a), kills(w, b), deeds(a)], [1, 1, 1]);
});

test('2549: as before: whoever has nothing more to hear from him shares the death and the deed', async (t) => {
  for (const council of [0, 50]) {
    const { w, a, b } = await friends(t, council);
    await kill(w, a);
    assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], `at ${council}`);
    await until(() => deeds(a) === 1 && deeds(b) === 1, `a deed for each (${council})`);
  }
});

test('2549: as before: two who are both still within his lines share it', async (t) => {
  const { w, a, b } = await friends(t, 10);
  await journal(w, a, 'council', 10);
  await kill(w, a);
  assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead']);
  await w.walk(b, FAR);
  await settle(2500);
  assert.equal(own(w, b), 'dead');
});
