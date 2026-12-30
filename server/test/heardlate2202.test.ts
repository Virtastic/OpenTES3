// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2202: Avis, on a line that is seconds late, says the word that moves the quest. "Done, come on!", and Brannoc, who stood
// beside them, runs out of the door. The server hears of the door first and of the word after it, and Brannoc was not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rec, stage } from './deadline';
import { eventsOf, groupWorld, settle, until, type Friend, type GroupWorld } from './partygroup';

const HALL = 'balmora, guild', FAR = '40,40';
const tables = { 'phase-quests.json': { fg_x: { name: 'X', stages: [10, 20, 30, 40] } }, 'phase-ref-effects.json': { stages: {}, writers: { 'fg_x:20': ['info:1'] } } };
const at = (w: GroupWorld, f: Friend) => rec(w, f).journal?.['fg_x'];
const together = async (t: Parameters<typeof groupWorld>[0]) => {
  const w = await groupWorld(t, {}, undefined, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await stage(w, b, 'fg_x', 10); await stage(w, a, 'fg_x', 10);
  await w.walk(a, HALL); await w.walk(b, HALL);
  return { w, a, b };
};
const says = (f: Friend, late: number) => setTimeout(() => f.c.sendEvent('JournalEntry', { questId: 'fg_x', index: 20 }), late);

for (const late of [300, 1000, 3000]) test(`2202: the word is heard ${late} ms late, and the friend is out of the door by then: it is theirs too`, async (t) => {
  const { w, a, b } = await together(t);
  says(a, late);
  await settle(100);
  await w.walk(b, FAR);
  await until(() => at(w, a) === 20, 'said');
  await until(() => at(w, b) === 20, 'and heard by both', 3_000);
  await stage(w, a, 'fg_x', 30);
  await settle();
  assert.equal(at(w, b), 30, 'and one more on its heels');
});

test('2202: who left long before the word was not there', async (t) => {
  const { w, a, b } = await together(t);
  await w.walk(b, FAR);
  b.me.cellChangedAt = Date.now() - 6_000;
  await stage(w, a, 'fg_x', 20);
  await settle(300);
  assert.equal(at(w, b), 10);
});

test('2202: the click on the door is late as well: the word was said before the server knew that the friend had clicked it', async (t) => {
  const { w, a, b } = await together(t);
  const NEXT = 'balmora, guild cellar';
  await w.walk(a, NEXT);
  await stage(w, a, 'fg_x', 20);
  await settle(1_000);
  b.c.sendEvent('UiBusy', { busy: true, kind: 'loading' });
  await settle(5_500); // still loading
  assert.equal(at(w, b), 10);
  await w.walk(b, NEXT);
  await until(() => at(w, b) === 20, 'theirs', 3_000);
});

test('2202: who stays where they are for longer than that is as far behind as before, and what is said beside them then is judged at once', async (t) => {
  const { w, a, b } = await together(t);
  await w.walk(a, 'balmora, guild cellar');
  await stage(w, a, 'fg_x', 20);
  await settle(5_300);
  await w.walk(a, HALL);
  await stage(w, a, 'fg_x', 30);
  await settle();
  assert.equal(at(w, b), 10);
  assert.equal(eventsOf(b.c, 'ChatMessage').filter((m) => String(m['code']).startsWith('srv.party.quest_behind')).length, 1);
});
