// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1378: A QUEST'S FIGHT WAS OVER FOR GOOD ONCE ITS PLAYER WAS GONE. A script orders StartCombat
// Player once (KarrodMovement, then it stops itself). In the original the opponent stays hostile whatever the
// player does; here his copy goes away with them (a Recall, a death, a reload), and he stood calm on their return:
// striking him was a crime, in Karrod's case behind a barred door among the King's guards.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { TestClient } from './helpers';
import { MW, ROOT } from './esmfacts';
// @ts-ignore -- a plain .mjs tool, no types
import * as scan from '../tools/scan-quests.mjs';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '6,6', SCRIPT = 'karrodmovement', HIT = 'almascript';
const world = (t: TestContext, again?: string): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } },
  { [CELL]: { 'c:50:0': { id: 'karrod', stages: ['tr_champion'], ops: ['startcombat'] } } },
  { 'script-classes.json': {
    [HIT]: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { answersBlow: true, journalRead: ['tr_sothasil'], refWrites: ['startcombat'] } },
    [SCRIPT]: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { journalRead: ['tr_champion'], refWrites: ['startcombat'] } } } }, again);
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const order = (f: { c: TestClient }, kind: string, args: Record<string, unknown>, script = SCRIPT) =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind, args: { ...args, order: true }, script });
const orders = (w: GroupWorld) => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['kind'] === 'combat' && (e['args'] as { on?: boolean }).on === true);
const stage = (w: GroupWorld, f: Friend, n: number) => w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tr_champion'] = n; });

async function duel(w: GroupWorld, f: Friend): Promise<void> {
  stage(w, f, 70);
  order(f, 'combat', { on: true, target: 'player' });
  await until(() => live(w).length === 1 && orders(w).length === 1, 'the duel');
}
async function gone(w: GroupWorld, f: Friend): Promise<void> {
  await w.walk(f, FAR); // a Recall is a cell change like any other
  await until(() => live(w).length === 0 && w.server.forks.size === 0, 'his copy goes with them');
}

test('finding 1378: the opponent a quest set on a player fights them again when they come back', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await duel(w, a);
  await gone(w, a);
  await settle(2300);
  assert.equal(orders(w).length, 1, 'nothing while they are away');
  await w.walk(a, CELL);
  await until(() => live(w).length === 1, 'he fights them again, with no blow of theirs');
  await until(() => orders(w).length === 2, 'and is told to');
  assert.equal(orders(w)[1]!['by'], a.id);
  assert.equal(orders(w)[1]!['vphase'], live(w)[0]!.phase, 'their own copy of him');
  assert.notEqual(w.server.world.avatarPhaseKey(b.me, CELL), live(w)[0]!.phase, 'whoever stood there sees nothing of it');
  await settle(4300);
  assert.equal(orders(w).length, 2, 'once per return');
});

test('finding 1378: the same after a reload in the middle of the duel', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await duel(w, a);
  a.c.close();
  await until(() => live(w).length === 0 && w.server.forks.size === 0, 'his copy goes with them');
  const back = await TestClient.connect(w.server.port);
  t.after(() => back.close());
  await back.joinExisting('Avis');
  back.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => live(w).length === 1 && orders(w).length === 2, 'the duel goes on');
});

// Read for finding 1476's "not mended": a walk is kept over a restart of the server, and so is this fight.
for (const [when, wait] of [['in the second the fight was ordered', 0], ['in the middle of the fight', 4500]] as const) {
  test(`finding 1378: the server restarts ${when}: he fights them when they are back, once`, async (t) => {
    const before = await world(t);
    const a = await before.join('Avis');
    await duel(before, a);
    if (wait > 0) await settle(wait);
    await before.stop();
    const w = await world(t, before.dataDir);
    const back = await w.join('Avis', true);
    await until(() => live(w).length === 1 && orders(w).length === 1, 'the duel goes on');
    assert.equal(orders(w)[0]!['by'], back.id);
    assert.equal(orders(w)[0]!['vphase'], live(w)[0]!.phase, 'their own copy of him');
    await settle(4300);
    assert.equal(orders(w).length, 1, 'told once');
  });
}

test('finding 1378: a friend fights on alone, and whoever comes back joins that same fight', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  await duel(w, a);
  const phase = live(w)[0]!.phase;
  assert.equal(w.server.world.variantRouteFor(c.me, CELL, X), phase, 'the friend is in it');
  await w.walk(a, FAR);
  await settle(2300);
  assert.deepEqual(live(w).map((v) => v.phase), [phase], 'he fights on with the friend');
  await w.walk(a, CELL);
  await until(() => orders(w).length === 2, 'he takes the first one on again');
  assert.equal(orders(w)[1]!['by'], a.id);
  assert.equal(orders(w)[1]!['vphase'], phase);
  assert.deepEqual(live(w).map((v) => v.phase), [phase], 'no second copy');
});

test('finding 1378: a script that writes the journal beside its order (GidarScript) does not end its own fight', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await duel(w, a);
  stage(w, a, 75); // the same frame's Journal, a moment later on the wire
  await settle(2300);
  await gone(w, a);
  await w.walk(a, CELL);
  await until(() => live(w).length === 1 && orders(w).length === 2, 'he fights them again');
});

test('finding 1378: a fight the script ended, or the quest has left behind, stays over', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await duel(w, a);
  order(a, 'combat', { on: false, target: 'player' }); // KarrodBeaten: StopCombat Player
  await until(() => eventsOf(w.peer, 'ScriptOrder').some((e) => (e['args'] as { on?: boolean }).on === false), 'he yields');
  await gone(w, a);
  await w.walk(b, FAR);
  await w.walk(a, CELL);
  await settle(6300);
  assert.equal(live(w).length, 0, 'he has yielded');

  await w.walk(a, FAR);
  await w.walk(b, CELL);
  stage(w, b, 70);
  order(b, 'combat', { on: true, target: 'player' });
  await until(() => live(w).length === 1, 'the other one\'s duel');
  await gone(w, b);
  stage(w, b, 80); // a friend's credit moved them past it
  await w.walk(b, CELL);
  await settle(6300);
  assert.equal(live(w).length, 0, 'the quest has gone on without the duel');
});

test('finding 1378: a fight the player began is still over when they break it off', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  stage(w, a, 70);
  w.blow(a, 50, 'karrod');
  await until(() => live(w).length === 1, 'the fight');
  await gone(w, a);
  await w.walk(a, CELL);
  await settle(6300);
  assert.equal(live(w).length, 0);
});

test('finding 1419: called off while the world simulation is starting again: he does not fight them when they return', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  await duel(w, a);
  assert.ok(w.server.playerStore.getCached(a.charId)?.calledOut?.[X], 'the fight is kept');
  w.peer.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.system), 'nobody simulates the cell');
  order(a, 'combat', { on: false });
  await settle(300);
  assert.equal(w.server.playerStore.getCached(a.charId)?.calledOut?.[X], undefined, 'their script ended it');
});

// almaScript (Almalexia), helsethScript, GaminScript: `if ( OnPCHitMe == 1 ) StartCombat Player`. The player began it. Kept, one
// stray blow made her an enemy on every return, and an online character has no earlier save to go back to.
test('finding 1418: a script that orders the fight because the player struck: over when they break it off, too', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis');
  w.blow(a, 50, 'karrod');
  await until(() => live(w).length === 1, 'the fight');
  order(a, 'combat', { on: true, target: 'player' }, HIT);
  await until(() => orders(w).length === 1, 'her script says so as well');
  await gone(w, a);
  await w.walk(a, CELL);
  await settle(6300);
  assert.equal(live(w).length, 0, 'she can be talked to again');
});

const answersBlow = (scan as { answersBlow(text: string): boolean }).answersBlow;
test('finding 1418: which scripts only answer a blow is read off their text', () => {
  const S = (body: string): boolean => answersBlow(`begin x\nshort OnPCHitMe\n${body}\nend`);
  assert.equal(S('if ( OnPCHitMe == 1 )\n"a b"->StartCombat Player\nset OnPCHitMe to 0\nendif'), true);
  assert.equal(S('if ( OnPCHitMe == 1 )\nset y to 1\nendif\nif ( GetJournalIndex q == 30 )\nStartCombat Player\nendif'), false, 'ColonyAlfbrand');
  assert.equal(S('if ( OnPCHitMe == 1 )\nset y to 1\nelse\nStartCombat Player\nendif'), false);
  assert.equal(S('if ( OnPCHitMe == 0 )\nStartCombat Player\nendif'), false);
  assert.equal(S('if ( GetAttacked == 1 )\nStartCombat dilborn\nendif'), false, 'not the player');
});

test('finding 1418: over the retail files', { skip: MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files' }, async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const classes = (scan as { scan(f: string[]): { scriptClasses: Record<string, { analysis?: { answersBlow?: boolean } }> } }).scan(defaultContentList(MW!)).scriptClasses;
  const is = (id: string): boolean => classes[id]?.analysis?.answersBlow === true;
  for (const id of ['almascript', 'helsethscript', 'karrodscript', 'karrodfightstopscript', 'gaminscript', 'gidarscript', 'sabinusscript', 'colonyhidar', 'bill_mt_writoran']) assert.ok(is(id), id);
  for (const id of ['karrodmovement', 'vivecarenascript', 'ritualtransform', 'colonyalfbrand', 'heartfanghuntscript', 'wereskaalscript', 'bill_synette_jeline', 'drathasthugscript', 'lorkhanheart']) assert.ok(classes[id] && !is(id), id);
});
