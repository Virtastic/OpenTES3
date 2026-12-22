// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1378: A QUEST'S FIGHT WAS OVER FOR GOOD ONCE ITS PLAYER WAS GONE. A script orders StartCombat
// Player once (KarrodMovement, then it stops itself). In the original the opponent stays hostile whatever the
// player does; here his copy goes away with them (a Recall, a death, a reload), and he stood calm on their return:
// striking him was a crime, in Karrod's case behind a barred door among the King's guards.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '6,6', SCRIPT = 'karrodmovement';
const world = (t: TestContext): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } },
  { [CELL]: { 'c:50:0': { id: 'karrod', stages: ['tr_champion'], ops: ['startcombat'] } } },
  { 'script-classes.json': { [SCRIPT]: { run: 'client', why: ['reads-player'], attachedTo: [], analysis: { journalRead: ['tr_champion'], refWrites: ['startcombat'] } } } });
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const order = (f: { c: TestClient }, kind: string, args: Record<string, unknown>) =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind, args: { ...args, order: true }, script: SCRIPT });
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
