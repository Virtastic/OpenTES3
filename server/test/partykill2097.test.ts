// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2097: WE BOTH HAVE THE ORDER TO KILL, BUT I STILL NEED HIM. Avis and Brannoc have the same order; Brannoc has begun another
// quest that moves on only by that person's word. Avis strikes, Brannoc stands by. [rules] partyKill = "needed" keeps the person for Brannoc;
// "shared" (the default) is as before. The rows are those of the retail files (questaudit-sides.test.ts asks the rule over all of them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40';
const quest = (stages: number[], end: number) => ({ name: 'q', kind: 'faction', stages, branches: [end] });
const CASES = {
  'Eydis, on Percius\'s order': { who: 'eydis fire-eye', kill: 'fg_killcronies', needs: 'fg_alofsfarm', stage: 40 },
  'Baladas, on a writ': { who: 'baladas demnevanni', kill: 'mt_writbaladas', needs: 'ht_baladasally', stage: 80 },
} as const;
const TABLES = {
  'story-kills.json': {
    'eydis fire-eye': [{ quest: 'fg_killcronies', index: 40, source: 'info:t:1', asks: 10 }, { quest: 'fg_killcronies', index: 100, source: 'info:t:2', asks: 10 }],
    'baladas demnevanni': [{ quest: 'mt_writbaladas', index: 80, source: 'script:t', from: 1 }, { quest: 'mt_writbaladas', index: 100, source: 'info:t:3' }],
  },
  'story-talk.json': { 'eydis fire-eye': [['fg_alofsfarm', 0, 99]], 'baladas demnevanni': [['ht_baladasally', 10, 49]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': { fg_killcronies: quest([10, 40, 100], 100), fg_alofsfarm: quest([10, 50, 100], 100), mt_writbaladas: quest([1, 10, 80, 90, 100], 100), ht_baladasally: quest([10, 30, 50, 100], 100) },
};
const needed = { rules: { partyKill: 'needed' } };
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[X]?.t;
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
const counted = (f: Friend, id: string) => eventsOf(f.c, 'WorldKillCount').filter((v) => v['refId'] === id).length;
const at = (w: GroupWorld, f: Friend, q: string) => w.server.playerStore.getCached(f.charId)?.journal?.[q];
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };
let deaths = 0;
async function kill(w: GroupWorld, who: Friend, recordId: string): Promise<void> {
  w.blow(who, 50, recordId);
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: ++deaths, killerPlayerId: who.id, killedRecordId: recordId, hitters: [who.id] });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}

for (const [name, c] of Object.entries(CASES)) {
  for (const leads of ['the killer', 'the other']) {
    test(`2097: ${name}: lives on for the friend who still needs them, dead for the killer (${leads} leads)`, async (t) => {
      const w = await groupWorld(t, needed, {}, TABLES);
      const a = await w.join('Avis'), b = await w.join('Brannoc');
      if (leads === 'the killer') w.party(a, b); else w.party(b, a);
      for (const f of [a, b]) await journal(f, c.kill, 10);
      await journal(b, c.needs, 10);
      await kill(w, a, c.who);
      assert.deepEqual([fact(w, a), fact(w, b)], ['dead', 'dead'], 'one body before the eyes of both');
      assert.deepEqual([counted(a, c.who), counted(b, c.who)], [1, 0], 'the kill is the killer\'s');
      await w.walk(b, FAR);
      await until(() => fact(w, b) === undefined, 'alive again for the friend');
      assert.equal(own(w, a), 'dead', 'and dead for the killer');

      // The order itself: the killer's next word of it still reaches the friend, a second blow is not asked for.
      await w.walk(b, CELL);
      await settle(300);
      await journal(a, c.kill, c.stage);
      await settle(400);
      assert.deepEqual([at(w, a, c.kill), at(w, b, c.kill)], [c.stage, c.stage], 'party credit as before');
      assert.equal(at(w, b, c.needs), 10, 'the other quest stays where it was');
    });
  }

  test(`2097: ${name}: a friend without such a quest shares the death, and so does everybody with the switch off`, async (t) => {
    const w = await groupWorld(t, needed, {}, TABLES);
    const a = await w.join('Avis'), b = await w.join('Brannoc'), d = await w.join('Dralas');
    w.party(a, b, d);
    for (const f of [a, b, d]) await journal(f, c.kill, 10);
    await journal(d, c.needs, 10); await journal(d, c.needs, 100); // done with them
    await kill(w, a, c.who);
    assert.deepEqual([a, b, d].map((f) => [own(w, f), counted(f, c.who)]), [['dead', 1], ['dead', 1], ['dead', 1]]);

    const off = await groupWorld(t, {}, {}, TABLES);
    const e = await off.join('Avis'), g = await off.join('Brannoc');
    off.party(e, g);
    for (const f of [e, g]) await journal(f, c.kill, 10);
    await journal(g, c.needs, 10);
    await kill(off, e, c.who);
    assert.deepEqual([own(off, g), counted(g, c.who)], ['dead', 1], 'the default');
  });
}

test('2097: who strikes a blow themselves has killed them, whatever they still needed', async (t) => {
  const c = CASES['Baladas, on a writ'], w = await groupWorld(t, needed, {}, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  for (const f of [a, b]) await journal(f, c.kill, 10);
  await journal(b, c.needs, 10);
  await kill(w, b, c.who);
  assert.deepEqual([own(w, a), own(w, b)], ['dead', 'dead'], 'Avis needs nothing of him: shared');
});

test('2097 with 1802 (partyTarget = "needed"): the body lies there while they stay; nobody rises before their eyes', async (t) => {
  const c = CASES['Eydis, on Percius\'s order'];
  const w = await groupWorld(t, { rules: { partyKill: 'needed', partyTarget: 'needed' } }, { [CELL]: { 'c:50:0': { id: c.who, stages: [`${c.kill}:40`] } } }, { ...TABLES, 'victim-refs.json': { [CELL]: { 'c:50:0': c.who } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  for (const f of [a, b]) await journal(f, c.kill, 10);
  await journal(b, c.needs, 10);
  await kill(w, a, c.who);
  await settle(5000);
  assert.deepEqual([fact(w, a), fact(w, b)], ['dead', 'dead'], 'one body before the eyes of both');
  await w.walk(b, FAR);
  await until(() => fact(w, b) === undefined, 'alive again for the friend');
  await w.walk(b, CELL);
  await until(() => w.server.partyPhase.worldOf(a.me, CELL) === b.charId, 'the friend comes back: the room is lent, both see the person alive');
});
