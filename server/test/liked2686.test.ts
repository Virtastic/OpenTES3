// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2686: whoever gives a contract likes the player more for it (ModDisposition beside the journal stage, 467 stages of the
// retail files). A friend credited with the stage is past the line, and was liked no better for it.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL, type Friend, type GroupWorld } from './partygroup';
import { Quests } from '../src/core/quests';
// @ts-expect-error -- an untyped .mjs tool
import { parseScript } from '../tools/scan-quests.mjs';
import { buildEffectTables } from '../src/phase/effectcheck';

Quests.MISSED_AFTER_MS = 50; // the first seconds after a join, in which a friend's steps wait
const GIVER = 777, KEY = `c:${GIVER}:1`, LINE = 'info:1';
const tables = {
  'phase-quests.json': {
    hides: { name: 'H', stages: [10, 100], likes: { 100: 10 } },
    one: { name: 'O', stages: [10, 50], likes: { 50: 7 } }, two: { name: 'T', stages: [10, 50], likes: { 50: 7 } }, // one line writes both
  },
  'phase-ref-effects.json': { stages: {}, writers: { 'one:50': [LINE], 'two:50': [LINE] } },
};
const likes = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.dispositions?.[KEY];
const stageOf = (w: GroupWorld, f: Friend, q: string) => w.server.playerStore.getCached(f.charId)?.journal?.[q];
const told = (f: Friend) => eventsOf(f.c, 'ActorDisposition').map((e) => e['personal']);
const talk = async (f: Friend) => {
  f.c.sendEvent('DialogueLock', { ref: contentRef(GIVER), cellKey: GROUP_CELL, want: true } as never);
  const r = await f.c.waitEvent('DialogueLockResult');
  assert.equal((r.value as { granted?: boolean }).granted, true, `${f.name} talks to the giver`);
};
async function pair(t: TestContext): Promise<{ w: GroupWorld; a: Friend; b: Friend }> {
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 60 } }, undefined, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  for (const f of [a, b]) for (const q of ['hides', 'one', 'two']) f.c.sendEvent('JournalEntry', { questId: q, index: 10 });
  await until(() => [a, b].every((f) => stageOf(w, f, 'two') === 10), 'both are on the quests');
  w.party(a, b);
  await settle(200);
  w.awake(a); w.awake(b);
  return { w, a, b };
}

test('2686: the friend credited with the stage is liked as much for it, on top of what there was, and the page hears it', async (t) => {
  const { w, a, b } = await pair(t);
  await talk(b); // a bribe of Brannoc's own, before
  b.c.sendEvent('ActorDisposition', { ref: contentRef(GIVER), cellKey: GROUP_CELL, disposition: 55, mod: 5 } as never);
  await until(() => likes(w, b)?.m === 5, 'the bribe');
  b.c.sendEvent('DialogueLock', { ref: contentRef(GIVER), cellKey: GROUP_CELL, want: false } as never);
  await talk(a);
  a.c.sendEvent('JournalEntry', { questId: 'hides', index: 100 });
  await until(() => stageOf(w, b, 'hides') === 100, 'Brannoc is credited');
  await until(() => told(b).includes(15), 'and his page is told');
  assert.equal(likes(w, b)?.m, 15);
  assert.equal(likes(w, b)?.cellKey, GROUP_CELL);
  assert.equal(likes(w, a), undefined, 'what Avis is liked is told by the page that ran the line');
});

test('2686: one line that writes two stages counts once', async (t) => {
  const { w, a, b } = await pair(t);
  await talk(a);
  a.c.sendEvent('JournalEntry', { questId: 'one', index: 50 });
  a.c.sendEvent('JournalEntry', { questId: 'two', index: 50 });
  await until(() => stageOf(w, b, 'two') === 50, 'both stages');
  await settle(100);
  assert.equal(likes(w, b)?.m, 7);
});

test('2686: both in a talk with the giver: what the friend\'s own talk changed comes on top and is not cut', async (t) => {
  const { w, a, b } = await pair(t);
  await talk(b); await talk(a);
  a.c.sendEvent('JournalEntry', { questId: 'hides', index: 100 });
  await until(() => likes(w, b)?.m === 10, 'credited in his own talk');
  b.c.sendEvent('ActorDisposition', { ref: contentRef(GIVER), cellKey: GROUP_CELL, disposition: 100, mod: 60 } as never); // 10, and 50 of bribes in the first second
  await until(() => likes(w, b)?.m !== 10, 'the end of his talk');
  assert.equal(likes(w, b)?.m, 60);
});

test('2686: a stage nobody was heard to say moves nobody\'s liking', async (t) => {
  const { w, a, b } = await pair(t);
  a.c.sendEvent('JournalEntry', { questId: 'hides', index: 100 });
  await until(() => stageOf(w, b, 'hides') === 100, 'Brannoc is credited');
  await settle(100);
  assert.equal(likes(w, b), undefined);
});

test('2686: the scanner: the speaker\'s own liking only, and the loader keeps what it knows', () => {
  const got = parseScript('Journal HH_IndEsp2 100\nModDisposition, 10\n"Aurane Frernis"->ModDisposition 25\nif ( x == 1 )\nJournal HH_IndEsp2 110\nmoddisposition -10\nendif');
  assert.deepEqual(got.likeGives, [{ quest: 'hh_indesp2', index: 100, likes: 10 }, { quest: 'hh_indesp2', index: 110, likes: -10 }]);
  const t = buildEffectTables({}, { q: { stages: [1, 2, 3], likes: { 1: 10, 2: -5, 3: 900 } } });
  assert.deepEqual([...t!.stageLikes!], [['q:1', 10]]);
});

test('2686: a character who has played everything keeps the oldest note, and the line it stands for pays no second time', async (t) => {
  const { w, a, b } = await pair(t);
  const notes = [`${LINE}|like`, ...Array.from({ length: 2100 }, (_, i) => `info:${i + 10}|like`)]; // more than the retail tables can make (1,888)
  w.server.playerStore.update(b.charId, (d) => { d.creditedItems = [...notes]; });
  await talk(a);
  a.c.sendEvent('JournalEntry', { questId: 'hides', index: 100 }); // one more note
  await until(() => likes(w, b)?.m === 10, 'liked for the hides');
  a.c.sendEvent('JournalEntry', { questId: 'one', index: 50 });
  await until(() => stageOf(w, b, 'one') === 50, 'the line of the oldest note');
  await settle(100);
  assert.equal(likes(w, b)?.m, 10);
  assert.equal(w.server.playerStore.getCached(b.charId)?.creditedItems?.includes(notes[0]!), true);
});
