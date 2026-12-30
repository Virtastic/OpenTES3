// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2743: THE MOUTH GOES WITH THE COUNCILOR. Avis murders Neloth, Brannoc stands beside with Arara Uvulas's errand open. Her own script switches
// her off once he is dead in the character's count, and nobody else can end the errand. Whoever strikes the blow gets what the original gives them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables } from '../src/phase/effectcheck';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

/* eslint-disable @typescript-eslint/no-explicit-any */
const X = 'c:50:1', SOAP = 'ht_sloadsoap', PRIDE = 'ht_drakepride', ORDER = 'mg_killtelvanni', FAR = '40,40';
const quest = (stages: number[]) => ({ name: 'q', kind: 'faction', stages, branches: [100] });
/** The rows are those of the retail files. */
const QUESTS = { [SOAP]: quest([10, 100]), [PRIDE]: quest([10, 100]), [ORDER]: quest([10, 100]) };
const TABLES = {
  'story-kills.json': { neloth: [{ quest: ORDER, index: 100, source: 't', asks: 10 }] },
  'story-talk.json': { neloth: [[PRIDE, 0, 99]], 'arara uvulas': [[SOAP, 0, 99]] },
  'story-mouths.json': { Neloth: ['Arara Uvulas'] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': QUESTS,
};
const rule = (mouths: Record<string, unknown> = TABLES['story-mouths.json']): ContentTable => {
  const t = ContentTable.defaults();
  t.effectTables = buildEffectTables({}, QUESTS as never);
  t.setStoryKills(TABLES['story-kills.json'] as never); t.setStoryTalk(TABLES['story-talk.json']); t.setStoryMouths(mouths);
  return t;
};

test('finding 2743: whose errand with the mouth is open keeps the councilor', () => {
  const t = rule(), old = rule({}), past = { [PRIDE]: 100 };
  const keeps = (c: ContentTable, friend: Record<string, number>, killer: Record<string, number>, needed = false, wanted = false) => c.storyGoesOnWith('neloth', friend, [killer], wanted, undefined, needed);
  assert.equal(keeps(t, { ...past, [SOAP]: 10 }, past), true, 'a murder, and he has nothing left to say to the friend');
  assert.equal(keeps(old, { ...past, [SOAP]: 10 }, past), false, 'as it was, and is with the tables of an older build');
  assert.equal(keeps(t, { [PRIDE]: 10, [SOAP]: 10 }, { [PRIDE]: 10 }), true, 'both still have to speak with him: his own lines alone would share the murder');
  assert.equal(keeps(t, { ...past, [SOAP]: 10 }, { ...past, [SOAP]: 10 }), true, 'the errand is the killer\'s too: with her gone for both, neither could hand it in');
  assert.equal(keeps(t, { ...past, [SOAP]: 10 }, { ...past, [ORDER]: 10 }), true, 'the killer had an order, the friend had not');
  for (const [name, friend] of [['done with it', { ...past, [SOAP]: 100 }], ['never asked for it', past]] as const) assert.equal(keeps(t, friend, past), false, name);
  assert.equal(keeps(t, { ...past, [SOAP]: 10, [ORDER]: 10 }, { ...past, [ORDER]: 10 }), false, 'the friend\'s own quest asks for this death');
  assert.equal(keeps(t, { ...past, [SOAP]: 10, [ORDER]: 10 }, { ...past, [ORDER]: 10 }, true), true, 'but not with partyKill = "needed" (finding 2097)');
  assert.equal(t.storyGoesOnWith('neloth', { ...past, [SOAP]: 10 }, []), true, 'nobody fought him (finding 2263)');
});

const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const counted = (f: Friend) => eventsOf(f.c, 'WorldKillCount').some((v) => v['refId'] === 'neloth');
async function kill(w: GroupWorld, who: Friend, helpers: Friend[] = []): Promise<void> {
  w.blow(who, 50, 'neloth');
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: w.server.forks.all()[0]!.phase, deathNo: 1,
    killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: 'neloth', hitters: [who, ...helpers].map((h) => h.id) });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}
const friends = async (t: Parameters<typeof groupWorld>[0], brannoc: Record<string, number>) => {
  const w = await groupWorld(t, {}, { [CELL]: { [X]: { id: 'neloth' } } }, TABLES), a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const [questId, index] of Object.entries(brannoc)) { // before the party, so that no stage is credited
    b.c.sendEvent('JournalEntry', { questId, index });
    await until(() => w.server.playerStore.getCached(b.charId)?.journal?.[questId] === index, `${questId} ${index}`);
  }
  w.party(a, b);
  return { w, a, b };
};

test('finding 2743: on the server: he is dead and counted for the murderer, and neither for the friend with the errand', async (t) => {
  const { w, a, b } = await friends(t, { [PRIDE]: 100, [SOAP]: 10 });
  await kill(w, a);
  assert.deepEqual([own(w, a)?.t, counted(a)], ['dead', true], 'the original\'s result: her script finds him dead');
  assert.equal(counted(b), false, 'no count reaches Brannoc, so her script leaves her where she is');
  await w.walk(b, FAR);
  await until(() => own(w, b) === undefined, 'and Neloth stands in Brannoc\'s world again');
});

test('finding 2743: on the server: shared as before with whoever struck a blow, and with whoever has no errand open', async (t) => {
  for (const [brannoc, helps] of [[{ [PRIDE]: 100, [SOAP]: 10 }, true], [{ [PRIDE]: 100, [SOAP]: 100 }, false]] as const) {
    const { w, a, b } = await friends(t, brannoc);
    await kill(w, a, helps ? [b] : []);
    assert.deepEqual([own(w, a)?.t, own(w, b)?.t, counted(b)], ['dead', 'dead', true], JSON.stringify(brannoc));
  }
});

test('finding 2743: over the retail files: the six mouths and nobody else, and no open errand of theirs is lost to a murder', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any;
  const t = scan(defaultContentList(MW!));
  assert.deepEqual(t.mouths, { aryon: ['galos mathendis'], 'baladas demnevanni': ['enar releth'], dratha: ['raven omayn'], gothren: ['mallam ryon'], neloth: ['arara uvulas'], therana: ['felisa ulessen'] });
  const table = ContentTable.defaults();
  table.effectTables = buildEffectTables(t.refEffects, t.quests);
  table.setStoryKills(t.storyKills); table.setStoryTalk(t.talk); table.setStoryMouths(t.mouths);
  const lost: string[] = [];
  let asked = 0;
  for (const [who, mouths] of Object.entries(t.mouths as Record<string, string[]>)) for (const m of mouths) for (const [q, , hi] of t.talk[m] as [string, number, number][]) {
    for (const at of (t.quests[q].stages as number[]).filter((n) => n > 0 && n <= hi && table.effectTables!.questFinishing?.get(q)?.has(n) !== true)) {
      asked += 1;
      if (!table.storyGoesOnWith(who, { [q]: at }, [{ [q]: at }])) lost.push(`${who}: ${q} ${at}`);
    }
  }
  assert.ok(asked >= 12, `${asked} places in an errand were asked about`);
  assert.deepEqual(lost, []);
});
