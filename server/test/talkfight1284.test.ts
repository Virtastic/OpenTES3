// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1284: a line of my own made somebody fight me (Eno Hlaalu, "Slay him"; Divayth Fyr, "you have killed
// someone dear to me"), or I killed a guild's head to take the place (sjoringScript). Brannoc, on a quest with the same
// person, only stands by: their own story with the dead goes on. No journal stage names such a death, so finding 1180
// took it for a kill no quest had asked for and friends on one quest shared it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '40,40', REF = contentRef(50);
const TABLES = {
  // The grandmaster takes the threads in (0 to 99) and offers the place (0 to 99); no stage names their death.
  'story-kills.json': {},
  'story-talk.json': { master: [['mt_thread', 0, 99], ['mt_head', 0, 99]] },
  'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
  'phase-quests.json': {
    mt_thread: { name: 't', kind: 'faction', stages: [10, 100], branches: [100] },
    mt_head: { name: 'h', kind: 'faction', stages: [20, 110], branches: [110] },
  },
  'content-table.json': { questItems: ['thread_glove'], questCarriers: { master: ['thread_glove'] } },
};
const RAISES = { masterscript: { run: 'client', why: ['reads-player'], attachedTo: ['master'],
  analysis: { onDeath: true, readsPlayer: ['pc-func:getpcrank', 'pc-func:pcraiserank'], refWrites: ['pcraiserank'], globalsRead: [], globalsWritten: [] } } };
const fact = (w: GroupWorld, f: Friend) => w.server.world.viewerFacts?.(f.charId, CELL)?.[X];
const counted = (f: Friend) => eventsOf(f.c, 'WorldKillCount').some((v) => v['refId'] === 'master');
const journal = async (f: Friend, questId: string, index: number) => { f.c.sendEvent('JournalEntry', { questId, index }); await settle(150); };

/** Avis's own dialogue line sets the NPC on them. */
async function pickAFight(w: GroupWorld, who: Friend, fights = 1): Promise<void> {
  w.peer.sendEvent('ActorDisposition', { ref: REF, cellKey: CELL, epoch: w.epoch, disposition: 50, ai: { fight: 30, flee: 10, alarm: 0 } });
  await settle();
  who.c.sendEvent('DialogueLock', { ref: REF, cellKey: CELL, want: true, rid: 'master' });
  await who.c.waitEvent('DialogueLockResult', (v) => (v as { granted?: boolean }).granted === true);
  who.c.sendEvent('ActorAI', { ref: REF, cellKey: CELL, epoch: 0, combat: who.id });
  who.c.sendEvent('DialogueLock', { ref: REF, cellKey: CELL, want: false });
  await until(() => w.server.forks.size === fights, 'the talk\'s private fight');
  await settle(300);
}
async function falls(w: GroupWorld, hitters: Friend[]): Promise<void> {
  const f = w.server.forks.all()[0]!;
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: REF, vphase: f.phase, deathNo: 1, killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id,
    killedRecordId: 'master', hitters: hitters.map((h) => h.id) });
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(200);
}
async function pair(t: test.TestContext, tables: Record<string, unknown> = TABLES) {
  const w = await groupWorld(t, {}, {}, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(a, 'mt_thread', 10); await journal(b, 'mt_thread', 10); // they work for the guild together
  await journal(a, 'mt_head', 20);
  return { w, a, b };
}
async function keeps(w: GroupWorld, a: Friend, b: Friend): Promise<void> {
  assert.deepEqual(fact(w, a), { t: 'dead' }, 'dead for Avis');
  assert.equal(counted(a), true, 'and the kill is Avis\'s');
  assert.equal(counted(b), false, 'not Brannoc\'s');
  await w.walk(b, FAR);
  await until(() => fact(w, b) === undefined, 'still there in Brannoc\'s own story');
  assert.deepEqual(fact(w, a), { t: 'dead' });
}

test('finding 1284: my own line made the fight: a friend who stood by keeps the one their quest needs', async (t) => {
  const { w, a, b } = await pair(t);
  await pickAFight(w, a);
  await falls(w, [a]);
  await keeps(w, a, b);
});

test('finding 1284: a guild\'s head killed for the place, no word said: the friend keeps them as well', async (t) => {
  const { w, a, b } = await pair(t, { ...TABLES, 'script-classes.json': RAISES });
  w.blow(a, 50, 'master');
  await until(() => w.server.forks.size === 1, 'the fight started');
  await falls(w, [a]);
  await keeps(w, a, b);
});

test('finding 1284: who strikes a blow in that fight has their part of it, as before', async (t) => {
  const { w, a, b } = await pair(t);
  await pickAFight(w, a);
  await falls(w, [a, b]);
  assert.equal(counted(b), true);
  await w.walk(b, FAR);
  await settle(4500); // two sweeps
  assert.deepEqual(fact(w, b), { t: 'dead' }, 'for good');
});

test('finding 1284: a kill nobody\'s line or place asked for stays the party\'s on one quest', async (t) => {
  const { w, a, b } = await pair(t);
  w.blow(a, 50, 'master');
  await until(() => w.server.forks.size === 1, 'the fight started');
  await falls(w, [a]);
  assert.equal(counted(b), true);
  assert.deepEqual(fact(w, b), { t: 'dead' });
});

test('finding 1284: both picked the fight in the same minute and one of them struck: the place is both\'s', async (t) => {
  const { w, a, b } = await pair(t);
  await journal(b, 'mt_head', 20);
  await pickAFight(w, a);
  await pickAFight(w, b);
  await falls(w, [a]);
  for (const f of [a, b]) { assert.equal(counted(f), true, f.name); assert.deepEqual(fact(w, f), { t: 'dead' }, f.name); }
  await w.walk(b, FAR);
  await settle(4500);
  assert.deepEqual(fact(w, b), { t: 'dead' }, 'Brannoc chose it as well');
});

test('finding 1284: two strangers take the place in the same minute: each kills their own, and a friend of the second keeps theirs', async (t) => {
  const w = await groupWorld(t, {}, {}, TABLES);
  const a = await w.join('Avis'), c = await w.join('Cyra'), d = await w.join('Dralas');
  w.party(c, d);
  for (const f of [a, c]) await journal(f, 'mt_head', 20);
  for (const f of [c, d]) await journal(f, 'mt_thread', 10);
  await pickAFight(w, a);
  const first = w.server.forks.all()[0]!.phase;
  await pickAFight(w, c, 2);
  const second = w.server.forks.all().map((f) => f.phase).find((p) => p !== first)!;
  const die = async (phase: string, by: Friend, deathNo: number) => { w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: REF, vphase: phase, deathNo,
    killerPlayerId: w.server.roster.inWorld().find((p) => p.system === true)!.id, killedRecordId: 'master', hitters: [by.id] }); await settle(400); };
  await die(first, a, 1);
  assert.deepEqual(fact(w, a), { t: 'dead' });
  assert.equal(fact(w, c)?.t, 'forked', 'Cyra still fights');
  assert.equal(counted(c), false);
  await die(second, c, 2);
  assert.deepEqual(fact(w, c), { t: 'dead' });
  assert.equal(counted(c), true);
  assert.equal(counted(d), false, 'Dralas only stood by');
  await w.walk(d, FAR);
  await until(() => fact(w, d) === undefined, 'still there in Dralas\'s own story');
});
