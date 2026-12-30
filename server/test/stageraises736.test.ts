// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 736: what a quest line adds to the character's own numbers (154 stages of Morrowind.esm raise the
// reputation, a skill or an attribute) belongs to the stage: a friend credited with it gets it, once per line, and the
// page that ran the line has it on the record whatever happens to that page next.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_CELL, contentRef, groupWorld, settle, until, eventsOf, type Friend, type GroupWorld } from './partygroup';
import { LINE_HOLD_MS } from '../src/core/owedgives';
// @ts-expect-error -- an untyped .mjs tool
import { parseScript } from '../tools/scan-quests.mjs';
import { buildEffectTables } from '../src/phase/effectcheck';

const LINE = 'info:1'; // one line that writes two stages, as each Hortator's does
const tables = {
  'phase-quests.json': {
    bowl: { name: 'B', stages: [10, 100], raises: { 100: { reputation: 5, 'skills:mercantile': 1 } } },
    hort: { name: 'H', stages: [10, 50], raises: { 50: { reputation: 4 } } },
    meet: { name: 'M', stages: [0, 1], raises: { 1: { reputation: 4 } } },
  },
  'phase-ref-effects.json': { stages: {}, writers: { 'hort:50': [LINE], 'meet:1': [LINE] } },
};
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)!;
const rep = (w: GroupWorld, f: Friend) => doc(w, f).stats?.reputation;
const merc = (w: GroupWorld, f: Friend) => doc(w, f).stats?.skills?.['mercantile'];
const level = (f: Friend, reputation: number) => f.c.sendEvent('PlayerLevel', { level: 1, reputation });
const stage = (f: Friend, questId: string, index: number, more: Record<string, boolean> = {}) => f.c.sendEvent('JournalEntry', { questId, index, ...more });

async function world(t: test.TestContext, names: string[]) {
  const w = await groupWorld(t, { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 60 } }, undefined, tables);
  const fs: Friend[] = [];
  for (const n of names) {
    const f = await w.join(n);
    f.c.sendEvent('PlayerSkills', { mercantile: 30, axe: 20 });
    level(f, 10);
    await until(() => rep(w, f) === 10 && merc(w, f) === 30, `${n}'s numbers`);
    stage(f, 'bowl', 10);
    await until(() => doc(w, f).journal?.['bowl'] === 10, `${n} is on the quest`);
    fs.push(f);
  }
  return { w, fs };
}
const left = async (w: GroupWorld, f: Friend) => {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === f.name), 'the page is gone');
  await w.server.flush();
};

test('736: the friend beside the one who talks gets the reputation and the skill of the line', async (t) => {
  const { w, fs: [a, b] } = await world(t, ['Avis', 'Brannoc']) as { w: GroupWorld; fs: [Friend, Friend] };
  w.party(a, b);
  w.awake(a); w.awake(b);
  stage(a, 'bowl', 100);
  await until(() => doc(w, b).journal?.['bowl'] === 100, 'Brannoc is credited');
  await until(() => eventsOf(b.c, 'SelfRaise').length === 1, 'Brannoc\'s page is told');
  assert.deepEqual(eventsOf(b.c, 'SelfRaise')[0]!['add'], { reputation: 5, 'skills:mercantile': 1 });
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31]);
  assert.equal(eventsOf(a.c, 'SelfRaise').length, 0, 'Avis\'s page ran the line itself');
  // What Brannoc's page said before it heard of it is the old total, with a skill point of its own in it.
  b.c.sendEvent('PlayerSkills', { mercantile: 30, axe: 21 });
  level(b, 10);
  await until(() => doc(w, b).stats?.skills?.['axe'] === 21, 'the older totals');
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31], 'still on the record');
  b.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 22 });
  level(b, 15);
  await until(() => doc(w, b).stats?.skills?.['axe'] === 22, 'the new totals');
  b.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 23 });
  await until(() => doc(w, b).stats?.skills?.['axe'] === 23, 'and again');
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31], 'once');
});

test('736: a page closed right after the line: the record has the raise', async (t) => {
  const { w, fs: [a] } = await world(t, ['Avis']) as { w: GroupWorld; fs: [Friend] };
  stage(a, 'bowl', 100);
  await until(() => doc(w, a).journal?.['bowl'] === 100, 'the stage');
  await left(w, a);
  const d = (await w.server.playerStore.get(a.charId))!;
  assert.deepEqual([d.stats?.reputation, d.stats?.skills?.['mercantile']], [15, 31]);
});

test('736: the totals of the page that ran the line, after the stage or before it: once', async (t) => {
  const { w, fs: [a, c] } = await world(t, ['Avis', 'Corin']) as { w: GroupWorld; fs: [Friend, Friend] };
  stage(a, 'bowl', 100);
  level(a, 15);
  a.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 21 });
  await until(() => doc(w, a).stats?.skills?.['axe'] === 21, 'after');
  assert.deepEqual([rep(w, a), merc(w, a)], [15, 31]);
  level(c, 15);
  c.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 21 });
  stage(c, 'bowl', 100);
  await until(() => doc(w, c).journal?.['bowl'] === 100, 'before');
  assert.deepEqual([rep(w, c), merc(w, c)], [15, 31]);
});

test('736: one line that writes two stages gives its raise once, to both', async (t) => {
  const { w, fs: [a, b] } = await world(t, ['Avis', 'Brannoc']) as { w: GroupWorld; fs: [Friend, Friend] };
  w.party(a, b);
  for (const f of [a, b]) { stage(f, 'hort', 10); stage(f, 'meet', 0); }
  await until(() => [a, b].every((f) => doc(w, f).journal?.['hort'] === 10 && doc(w, f).journal?.['meet'] === 0), 'both on both quests');
  w.awake(a); w.awake(b);
  stage(a, 'hort', 50); stage(a, 'meet', 1);
  await until(() => doc(w, b).journal?.['meet'] === 1 && doc(w, a).journal?.['meet'] === 1, 'both stages, both friends');
  assert.deepEqual([rep(w, a), rep(w, b)], [14, 14]);
  await until(() => eventsOf(b.c, 'JournalEntry').some((e) => e['questId'] === 'meet' && e['index'] === 1), 'Brannoc\'s page has both');
  await until(() => eventsOf(b.c, 'SelfRaise').length > 0, 'and the raise');
  assert.equal(eventsOf(b.c, 'SelfRaise').length, 1);
});

test('736: the page closed between the two stages of one line: the replayed one gives nothing more', async (t) => {
  const { w, fs: [a] } = await world(t, ['Avis']) as { w: GroupWorld; fs: [Friend] };
  stage(a, 'hort', 10); stage(a, 'meet', 0);
  stage(a, 'hort', 50);
  stage(a, 'meet', 1, { stored: true });
  await until(() => doc(w, a).journal?.['meet'] === 1, 'both stages');
  assert.equal(rep(w, a), 14);
  assert.equal(eventsOf(a.c, 'SelfRaise').length, 0);
});

test('736: a stage a closed page never got through: the new page is told', async (t) => {
  const { w, fs: [a] } = await world(t, ['Avis']) as { w: GroupWorld; fs: [Friend] };
  stage(a, 'bowl', 100, { stored: true });
  await until(() => eventsOf(a.c, 'SelfRaise').length === 1, 'told');
  assert.deepEqual([rep(w, a), merc(w, a)], [15, 31]);
});

// Finding 2220: both stand before the same person and choose the same line in the same moment.
async function sameLine(t: test.TestContext) {
  const { w, fs: [a, b] } = await world(t, ['Avis', 'Brannoc']) as { w: GroupWorld; fs: [Friend, Friend] };
  w.party(a, b);
  w.awake(a); w.awake(b);
  b.c.sendEvent('DialogueLock', { ref: contentRef(777), cellKey: GROUP_CELL, want: true });
  await until(() => w.server.quests.talkingOrJustTalked(b.id), 'Brannoc talks');
  return { w, a, b };
}
const OWN = { actor: 'sigvatr' };
const said = (f: Friend) => f.c.sendEvent('JournalEntry', { questId: 'bowl', index: 100, ...OWN });
const credited = (w: GroupWorld, b: Friend) => until(() => doc(w, b).journal?.['bowl'] === 100, 'Brannoc is credited');

test('2220: both say the line, the friend is heard first: the raise is there once, and the page is told nothing', async (t) => {
  const { w, a, b } = await sameLine(t);
  said(a);
  await credited(w, b);
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31], 'on the record at once');
  said(b);
  level(b, 15);
  b.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 21 });
  await settle(LINE_HOLD_MS + 400);
  assert.equal(eventsOf(b.c, 'SelfRaise').length, 0);
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31]);
});

test('2220: the same, and their numbers were heard before their step', async (t) => {
  const { w, a, b } = await sameLine(t);
  said(a);
  await credited(w, b);
  level(b, 15);
  b.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 21 });
  said(b);
  await settle(LINE_HOLD_MS + 400);
  assert.equal(eventsOf(b.c, 'SelfRaise').length, 0);
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31]);
});

test('2220: talking, and no line of their own, or only a script of theirs wrote the stage: told a moment later, once', async (t) => {
  const { w, a, b } = await sameLine(t);
  said(a);
  await credited(w, b);
  stage(b, 'bowl', 100); // no speaker: a script
  level(b, 10);
  b.c.sendEvent('PlayerSkills', { mercantile: 30, axe: 21 });
  await until(() => doc(w, b).stats?.skills?.['axe'] === 21, 'the older totals');
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31]);
  assert.equal(eventsOf(b.c, 'SelfRaise').length, 0, 'not yet');
  await until(() => eventsOf(b.c, 'SelfRaise').length === 1, 'told');
  assert.deepEqual(eventsOf(b.c, 'SelfRaise')[0]!['add'], { reputation: 5, 'skills:mercantile': 1 });
  level(b, 15);
  b.c.sendEvent('PlayerSkills', { mercantile: 31, axe: 22 });
  await until(() => doc(w, b).stats?.skills?.['axe'] === 22, 'the new totals');
  assert.deepEqual([rep(w, b), merc(w, b)], [15, 31]);
});

test('2220: gone while it is held: the record has it, and names it for the page that comes back', async (t) => {
  const { w, a, b } = await sameLine(t);
  said(a);
  await credited(w, b);
  await left(w, b);
  const d = (await w.server.playerStore.get(b.charId))!;
  assert.deepEqual([d.stats?.reputation, d.stats?.skills?.['mercantile']], [15, 31]);
  assert.deepEqual(d.raises?.map((r) => r.add), [{ reputation: 5, 'skills:mercantile': 1 }]);
});

test('736: the scanner: the player\'s own numbers only, and the loader keeps what it knows', () => {
  const got = parseScript('Journal MS_Piernette 100\nplayer->modMercantile 1\nplayer->ModReputation 5\nmodReputation 2\nygfa->modDisposition 20\nplayer->ModStrength -1');
  assert.deepEqual(got.raiseGives, [{ quest: 'ms_piernette', index: 100, raises: { 'skills:mercantile': 1, reputation: 5 } }]);
  const t = buildEffectTables({}, { q: { stages: [1, 2], raises: { 1: { reputation: 5, 'spells:fireball': 1 }, 2: { 'skills:axe': 900 } } } });
  assert.deepEqual([...t!.stageRaises!], [['q:1', { reputation: 5 }]]);
});
