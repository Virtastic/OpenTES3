// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2332: WHO MUST LIVE FOR MY QUEST DIES BY MY FRIEND'S HAND. Brannoc is to cure somebody who has no word for him: a spell moves
// the quest on, and her death can only end it badly. Avis, who has no part in it, strikes her down beside him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40';
const TABLES = {
  // cure 200: the giver hears that she is dead; hunt 100: a man a quest wants dead (the end is paid)
  'story-kills.json': { sick: [{ quest: 'cure', index: 200, source: 'info:t:1', harm: true }], pilgrim: [{ quest: 'cure', index: 200, source: 'info:t:3', harm: true }], outlaw: [{ quest: 'hunt', index: 120, source: 'info:t:2' }],
    cow: [{ quest: 'clan', index: 110, source: 'script:cow', from: 100, fails: true }] }, // finding 2740: the right to feed (100) is lost by her death
  'story-talk.json': { pilgrim: [['cure', 0, 99]] }, // has a word for both besides
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': {
    cure: { name: 'c', kind: 'faction', stages: [10, 50, 100, 200], branches: [100, 200], byDeath: [200] },
    hunt: { name: 'h', kind: 'faction', stages: [70, 100, 120], branches: [100, 120], byDeath: [120] },
    clan: { name: 'v', kind: 'faction', stages: [90, 100, 110], branches: [90, 100, 110] },
  },
};
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
const sees = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[X]?.t;
const counted = (f: Friend, id: string) => eventsOf(f.c, 'WorldKillCount').some((v) => v['refId'] === id);
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };
async function kill(w: GroupWorld, who: Friend, recordId: string): Promise<void> {
  w.blow(who, 50, recordId);
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1, killerPlayerId: who.id, killedRecordId: recordId, hitters: [who.id] });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}

for (const at of [10, 50]) test(`2332: she lives on for the friend who is to cure her (${at})`, async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(b, 'cure', at);
  await kill(w, a, 'sick');
  assert.deepEqual([counted(a, 'sick'), counted(b, 'sick')], [true, false], 'the kill is Avis\'s alone');
  assert.deepEqual([sees(w, a), sees(w, b)], ['dead', 'dead'], 'one body before the eyes of both');
  await w.walk(b, FAR);
  await until(() => sees(w, b) === undefined, 'alive again in Brannoc\'s own world');
  assert.deepEqual([own(w, a), own(w, b)], ['dead', undefined]);
});

test('2332: as before when both are on that quest, when the friend is done with it, and for a man the quest wants dead', async (t) => {
  for (const [who, quest, killer, friend] of [['sick', 'cure', 10, 10], ['sick', 'cure', 0, 100], ['outlaw', 'hunt', 0, 70]] as const) {
    const w = await groupWorld(t, {}, {}, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    if (killer) await journal(a, quest, killer);
    if (friend >= 100) await journal(b, quest, 50);
    await journal(b, quest, friend);
    await kill(w, a, who);
    assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], `${who} ${killer} ${friend}`);
  }
});

test('2332: whoever strikes her has killed her', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(b, 'cure', 10);
  await kill(w, b, 'sick');
  assert.equal(own(w, b), 'dead');
});

// The second half, [rules] partyFailure = "killer": the maintainer's decision of 24 December.
const alone = { rules: { partyFailure: 'killer' } };
test('2332: "killer": both are to cure her and one strikes her dead: the quest has failed for the killer alone', async (t) => {
  for (const [who, rules, friend] of [['sick', alone, undefined], ['pilgrim', alone, undefined], ['pilgrim', {}, 'dead']] as const) {
    const w = await groupWorld(t, rules, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
    w.party(a, b);
    await journal(a, 'cure', 10); await journal(b, 'cure', 10);
    await kill(w, a, who);
    await w.walk(b, FAR); // until then the body lies before both (finding 1180: a death lent for as long as they stay)
    if (friend) await settle(2500); else await until(() => own(w, b) === undefined, 'alive again in Brannoc\'s own world');
    assert.deepEqual([own(w, a), own(w, b)], ['dead', friend], who);
    assert.equal(counted(b, who), friend === 'dead', `${who}: whom the giver asks after`);
  }
});

test('2332: "killer": a man the quest wants dead is dead for both, as before', async (t) => {
  const w = await groupWorld(t, alone, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'hunt', 70); await journal(b, 'hunt', 70);
  await kill(w, a, 'outlaw');
  assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead']);
});

for (const partyTarget of ['leader', 'needed', 'story']) test(`2332: "killer", and the leader is the killer: partyTarget "${partyTarget}"`, async (t) => {
  const w = await groupWorld(t, { rules: { partyFailure: 'killer', partyTarget } }, { [CELL]: { 'c:50:0': { id: 'sick', stages: ['cure:200'] } } }, { ...TABLES, 'victim-refs.json': { [CELL]: { 'c:50:0': 'sick' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), of = (f: Friend) => w.server.partyPhase.worldOf(f.me, CELL);
  w.party(a, b);
  await journal(a, 'cure', 10); await journal(b, 'cure', 10);
  await until(() => of(b) === a.charId, 'one world, the leader\'s');
  await kill(w, a, 'sick');
  await w.walk(b, FAR);
  await until(() => own(w, b) === undefined, 'alive again in Brannoc\'s own world');
  await w.walk(b, CELL); // and back beside the leader
  if (partyTarget === 'leader') {
    await settle(4000);
    assert.deepEqual([of(a), of(b)], [a.charId, a.charId], 'the leader\'s world, where she is dead');
  } else await until(() => of(a) === b.charId && of(b) === b.charId, 'the friend\'s room, where she stands', 40_000);
  assert.deepEqual([own(w, a), own(w, b)], ['dead', undefined]);
});

// Finding 2740: a quest has ended with a right (a vampire may feed on the clan's cattle, 100), and the death of one of them takes it back (110).
test('2740: a friend without that right kills one of the cattle: who may feed on them keeps the right', async (t) => {
  for (const [rules, killer, friend, kept] of [[{}, 0, 100, true], [{}, 90, 100, true], [{}, 100, 100, false], [alone, 100, 100, true], [{}, 0, 90, false], [{}, 0, 110, false]] as const) {
    const w = await groupWorld(t, rules, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc'), what = `${JSON.stringify(rules)} ${killer} ${friend}`;
    w.party(a, b);
    if (killer) await journal(a, 'clan', killer);
    await journal(b, 'clan', friend);
    await kill(w, a, 'cow');
    assert.deepEqual([counted(a, 'cow'), counted(b, 'cow')], [true, !kept], `whose kill: ${what}`);
    if (!kept) { assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], what); continue; }
    await w.walk(b, FAR);
    await until(() => own(w, b) === undefined, `not dead in Brannoc's own world: ${what}`);
    assert.equal(own(w, a), 'dead', what);
  }
});

test('2740: whoever kills one has lost the right', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(b, 'clan', 100);
  await kill(w, b, 'cow');
  assert.deepEqual([counted(b, 'cow'), own(w, b)], [true, 'dead']);
});

// In the game the cattle stand nowhere in the data: levelled spawns, named by a net id, dead for all who see them. Whose page hears OnDeath decides.
test('2740: a levelled one: only the friend who struck her hears of the death', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, {}, { ...TABLES, 'script-classes.json': { cow: { run: 'client' }, lookout: { run: 'world' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(b, 'clan', 100);
  let temp = 0;
  const dies = async (by: Friend): Promise<number> => {
    w.peer.sendEvent('ObjectSpawnRequest', { tempId: ++temp, recordId: 'cow', cellKey: CELL, x: 4096, y: 4096, z: 0, rotZ: 0, count: 1, actor: true });
    const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === temp)).value as { netId: number }).netId;
    w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, net, killerPlayerId: w.peer.playerId, deathNo: 1, killedRecordId: 'cow', lev: true, hitters: [by.id] });
    await by.c.waitEvent('ActorOnDeath', (v) => (v as { net?: number }).net === net);
    await settle(300);
    return net;
  };
  const heard = (f: Friend, net: number) => eventsOf(f.c, 'ActorOnDeath').some((v) => v['net'] === net);
  assert.equal(heard(b, await dies(a)), false, 'Avis struck her: Brannoc\'s page writes no 110');
  await dies(b); // his own blow: waitEvent took the word of it
});
