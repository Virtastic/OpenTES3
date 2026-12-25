// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1182: A FRIEND FURTHER ON. A quest effect is also written for the friends beside its causer whose own
// quest has it (partyphase.ts sharers). A friend who had long passed that stage took it a second time: the Mages Guild people whom
// TG_LootAldruhnMG 10 sends away and 100 brings back went from the world of a friend who had finished it, for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Y = 'c:51:1';
const eff = (op: string, target: string, value: number, args: string[] = []) => ({ op, cmd: op, args, source: 'script:s', site: `script:s:${value}`, when: [{ quest: 'loot', cmp: 'ge', value }], target });
const REFS = { [CELL]: { 'c:50:0': { id: 'edwinna', ops: ['disable', 'enable'], stages: ['loot:10', 'loot:100'] }, 'c:51:0': { id: 'mehra', ops: ['move'], stages: ['loot:10', 'loot:20'] } } };
const TABLES = {
  'phase-ref-effects.json': { stages: { 'loot:10': [eff('disable', 'edwinna', 10), eff('move', 'mehra', 10)], 'loot:20': [eff('move', 'mehra', 20)], 'loot:100': [eff('enable', 'edwinna', 100)] }, unattributed: [], writers: {} },
  'phase-quests.json': { loot: { name: 'l', kind: 'faction', stages: [5, 10, 20, 100], branches: [100] } },
};
const fact = (w: GroupWorld, f: Friend, ref = X) => w.server.world.viewerFacts?.(f.charId, CELL)?.[ref];
const journal = async (f: Friend, index: number) => { f.c.sendEvent('JournalEntry', { questId: 'loot', index }); await settle(150); };
/** The last stage the server put in this friend's journal by itself. */
const credited = (f: Friend) => eventsOf(f.c, 'JournalEntry').at(-1)?.['index'];
const enabled = async (f: Friend, on: boolean) => { f.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: CELL, enabled: on, script: '@dialogue:aengoth' }); await settle(250); };

test('finding 1182: what a friend\'s quest did long ago is not done to them again by yours', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  await journal(b, 100); // finished: she went and came back
  await journal(d, 20);
  await journal(c, 10);
  w.party(a, b, c, d);
  await journal(a, 10);
  await enabled(a, false);
  assert.equal(fact(w, a)?.t, 'disabled');
  assert.equal(fact(w, c)?.t, 'disabled', 'Cyra is as far as Avis: shared as before');
  assert.equal(fact(w, b), undefined, 'Brannoc\'s guild hall keeps her');
  a.c.sendEvent('ScriptEffect', { ref: contentRef(51), cellKey: CELL, kind: 'move', args: { x: 100, y: 200, z: 0, rotZ: 0, destCellKey: 'the cells' }, script: '@dialogue:aengoth' });
  await settle(300);
  assert.equal(fact(w, a, Y)?.t, 'moved');
  assert.equal(fact(w, c, Y)?.t, 'moved');
  assert.equal(fact(w, d, Y), undefined, 'Dralas has sent her on from there (20): not back again');
});

test('finding 1182: what the leader\'s step does is shared with a friend about to take it, or level', async (t) => {
  const w = await groupWorld(t, {}, REFS, TABLES);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(b, 5);
  await journal(a, 5);
  await enabled(a, false); // the line sends her away before it writes 10
  assert.equal(fact(w, b)?.t, 'disabled');
  await journal(a, 10);
  assert.equal(credited(b), 10, 'party credit, as before');
  await journal(a, 100); // from 10 to 100 by the reward line: 20 is another road
  await journal(b, 100);
  await enabled(a, true);
  assert.equal(fact(w, a), undefined);
  assert.equal(fact(w, b), undefined, 'and she is back for both');
});

test('finding 1183: a friend whose quest stays a step behind keeps whom the leader\'s step takes away', async (t) => {
  // Ingwold (MS_HatAndSkirt 50) and Satyana leave when their player comes back to the cell: a friend who was elsewhere at the
  // stage walks in beside them. Here the step is one that is never credited, which leaves the friend behind in the same way.
  const w = await groupWorld(t, {}, REFS, { ...TABLES, 'phase-quests.json': { loot: { ...TABLES['phase-quests.json'].loot, journey: [10] } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await journal(b, 5);
  await journal(a, 5);
  await journal(a, 10);
  assert.equal(credited(b), undefined, 'not credited: theirs to take');
  await enabled(a, false);
  assert.equal(fact(w, a)?.t, 'disabled');
  assert.equal(fact(w, b), undefined, 'Brannoc has still to speak to her');
});

// Finding 1184: IL_RescueRagash asks 10, 40, then 50 "follow me". A friend still at 10 is not credited 50 (they would skip 40).
test('finding 1184: a friend whose quest is not there yet only walks along: the one they have still to free is where they were', async (t) => {
  const tables = { ...TABLES, 'phase-ref-effects.json': { stages: { 'loot:20': [eff('aifollow', 'edwinna', 20)] }, unattributed: [], writers: {} } };
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'edwinna', ops: ['aifollow'], stages: ['loot:20'] } } }, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  await journal(b, 5);
  await journal(a, 10);
  await journal(c, 10);
  w.party(a, b, c);
  await journal(a, 20);
  assert.equal(credited(b), undefined, 'two steps behind');
  assert.equal(credited(c), 20);
  assert.equal(w.server.world.onEscortOrder!(a.me, CELL, CELL, X, undefined), 'forked');
  assert.equal(fact(w, b)?.t, 'forked', 'the friend walks along with the same one');
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, vphase: w.server.phases.keyOf(a.charId, CELL)!, deathNo: 1, killedRecordId: 'edwinna' });
  await until(() => fact(w, a)?.t === 'dead', 'she dies on the way');
  assert.equal(fact(w, c)?.t, 'dead', 'on the same walk');
  await w.walk(b, '40,40');
  await until(() => fact(w, b) === undefined, 'she is alive where Brannoc has still to find her');
  assert.equal(eventsOf(b.c, 'WorldKillCount').length, 0);
});

// Vivec carries Wraithguard (misc_wraithguard_no_equip), which the back path of the main quest is made from (CX_BackPath 50). Two
// friends on the main quest, one kills him: both have lost his line (B8_MeetVivec), so both must have what he carried.
test('friends on one main quest, one of them kills Vivec: whoever loses him is given the Wraithguard he carried', async (t) => {
  const W = 'misc_wraithguard_no_equip';
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'vivec_god' } } }, {
    'content-table.json': { uniqueActors: ['vivec_god'], questItems: [W], questCarriers: { vivec_god: [W] } },
    'story-talk.json': { vivec_god: [['b8_meetvivec', 0, 49], ['b8_meetvivec', 51, 54]] },
    'phase-ref-effects.json': { stages: {}, unattributed: [], writers: {} },
    'phase-quests.json': { b8_meetvivec: { name: 'v', kind: 'main', stages: [1, 5, 50, 55], branches: [50, 55] }, errand: { name: 'e', kind: 'side', stages: [10, 100], branches: [100] } },
  });
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  for (const f of [a, b]) f.c.sendEvent('JournalEntry', { questId: 'b8_meetvivec', index: 5 });
  c.c.sendEvent('JournalEntry', { questId: 'errand', index: 10 });
  await settle(300);
  w.blow(a, 50, 'vivec_god');
  await until(() => w.server.forks.size === 1, 'the fight started');
  w.copyDies(w.server.forks.all()[0]!.phase, 50, a, 'vivec_god');
  await until(() => w.server.forks.size === 0, 'the fight is over');
  await settle(500);
  const has = (f: Friend) => (w.server.playerStore.getCached(f.charId)?.questLoot ?? []).filter((k) => k.endsWith(`|${W}`)).length;
  assert.deepEqual([fact(w, a)?.t, has(a)], ['dead', 1], 'the killer');
  assert.deepEqual([fact(w, b)?.t, has(b)], ['dead', 1], 'the friend who struck no blow');
  assert.equal(has(c), 0, 'Cyra has no part in it');
  await w.walk(c, '40,40');
  await until(() => fact(w, c) === undefined, 'and can still meet him');
});
