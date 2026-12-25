// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1478: THE FIGHT THE BET WAS ON. MS_BattleBots1: the player pays, each robot's script sets it on the other ONCE
// (its local `fight` is kept with the character), and Ignatius only says goodbye until one of them is dead. The robots stand
// behind a force field: a fight that got lost can never be finished, and the stake is gone. One fight per bet, one result per bet.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { KillEffects } from '../src/core/killeffects';
import type { CellStore } from '../src/persist/cellstore';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const SPHERE = 50, STEAM = 51, FAR = '6,6', PASS = 2300; // the server's pass
const ID: Record<number, string> = { [SPHERE]: 'centurion_sphere_bbot1', [STEAM]: 'centurion_steam_bbot2' };
const SCRIPT: Record<number, string> = { [SPHERE]: 'battlebot1script', [STEAM]: 'battlebot2script' };
const key = (i: number) => `c:${i}:0`, live = (i: number) => `c:${i}:1`; // as the tables name it, and as this world does
const row = (id: string) => ({ run: 'client', why: ['reads-player'], attachedTo: [id], analysis: { journalRead: ['ms_battlebots2'], refWrites: ['startcombat'], fights: Object.values(ID), actsFromZero: ['fight'] } });
const world = (t: TestContext, again?: string): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } },
  { [CELL]: Object.fromEntries([SPHERE, STEAM].map((i) => [key(i), { id: ID[i]!, stages: ['ms_battlebots2:1'], ops: ['startcombat'] }])) },
  { 'script-classes.json': { [SCRIPT[SPHERE]!]: row(ID[SPHERE]!), [SCRIPT[STEAM]!]: row(ID[STEAM]!) },
    'phase-ref-effects.json': { targets: {}, stages: {} },
    'phase-quests.json': { ms_battlebots1: { stages: [1, 10, 20, 60, 70, 80, 90, 100], ownDeaths: Object.values(ID) }, ms_battlebots2: { stages: [1, 10, 20] } } }, again);

/** What the simulator was told to begin: 'sphere' and 'steam' in turn. */
const fights = (peer: TestClient): string[] => eventsOf(peer, 'ScriptOrder')
  .filter((e) => e['kind'] === 'combat' && (e['args'] as Body)['on'] === true && Object.values(ID).includes(String((e['args'] as Body)['target'])))
  .map((e) => (String((e['args'] as Body)['target']) === ID[STEAM] ? 'sphere' : 'steam'));
const both = ['sphere', 'steam'];
const setOn = (f: Friend, i: number) => f.c.sendEvent('ScriptEffect', { ref: contentRef(i), cellKey: CELL, kind: 'combat',
  args: { on: true, target: ID[i === SPHERE ? STEAM : SPHERE], order: true }, script: SCRIPT[i]! } as never);
const bet = (f: Friend) => { setOn(f, SPHERE); setOn(f, STEAM); };
const falls = (w: GroupWorld, i: number, no = 1) => w.peer.sendEvent('ActorDeath', { ref: contentRef(i), cellKey: CELL, epoch: w.epoch, deathNo: no, killedRecordId: ID[i]! } as never);
const cells = (w: GroupWorld) => (w.server.world as unknown as { cells: CellStore }).cells;
const lies = (w: GroupWorld, i: number) => cells(w).getCached(CELL)?.actorDeaths?.[live(i)] !== undefined;
/** It is put back up, as 2 game hours do. */
const rises = (w: GroupWorld, i: number) => { assert.ok(lies(w, i)); delete cells(w).getCached(CELL)!.actorDeaths![live(i)]; };
/** Do they have the result: is the robot dead in their own story? */
const result = (w: GroupWorld, f: Friend, i = STEAM) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[live(i)]?.t === 'dead';
async function placed(w: GroupWorld, f: Friend): Promise<void> {
  bet(f);
  await until(() => fights(w.peer).length === 2, 'the fight begins');
  assert.deepEqual(fights(w.peer).sort(), both);
}
/** Out, past the server's pass, and in again. */
async function outAndIn(w: GroupWorld, f: Friend, passes = 1): Promise<void> {
  await w.walk(f, FAR);
  await settle(PASS * passes);
  await w.walk(f, CELL);
}

test('finding 1478: the bettor walks out of the house in the middle of the fight and comes back: it goes on', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await placed(w, a);
  await settle(PASS * 2);
  assert.equal(fights(w.peer).length, 2, 'said once while they watch');
  await w.walk(a, FAR);
  await settle(PASS * 2);
  assert.equal(fights(w.peer).length, 2, 'nothing while they are away');
  await w.walk(a, CELL);
  await until(() => fights(w.peer).length === 4, 'the robots are told again');
  assert.deepEqual(fights(w.peer).slice(2).sort(), both);
  await settle(PASS * 2);
  assert.equal(fights(w.peer).length, 4, 'once per return');
  falls(w, STEAM);
  await until(() => result(w, a), 'the bet has its result');
  await outAndIn(w, a);
  await settle(PASS * 3);
  assert.equal(fights(w.peer).length, 4, 'and no second fight');
});

test('finding 1478: a reload of the page, or a dropped line, in the middle of the fight', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await placed(w, a);
  a.c.close();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Avis'), 'they are gone');
  const back = await w.join('Avis', true);
  await until(() => fights(w.peer).length === 4, 'the robots are told again');
  falls(w, SPHERE);
  await until(() => result(w, back, SPHERE), 'the bet has its result');
  await outAndIn(w, back);
  await settle(PASS * 3);
  assert.equal(fights(w.peer).length, 4, 'and no second fight');
});

test('finding 1478: the server restarts in the middle of the fight', async (t) => {
  const before = await world(t);
  await placed(before, await before.join('Avis'));
  await before.stop();
  const w = await world(t, before.dataDir), a = await w.join('Avis', true);
  await until(() => fights(w.peer).length === 2, 'the new simulator is told');
  assert.deepEqual(fights(w.peer).sort(), both);
  falls(w, STEAM);
  await until(() => result(w, a), 'the bet has its result');
});

test('finding 1478: the simulator alone restarts while they stand there', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await placed(w, a);
  await settle(PASS);
  w.peer.close();
  await settle(300);
  const sim = await TestClient.simPeer(w.server.port, 'peer-secret-1', 'simpeer-second');
  t.after(() => sim.close());
  sim.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => fights(sim).length === 2, 'the new simulator is told');
  assert.deepEqual(fights(sim).sort(), both);
  await settle(PASS * 2);
  assert.equal(fights(sim).length, 2, 'once');
});

test('finding 1478: two strangers bet within the same two minutes: one fight, and each has their own result from it', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await placed(w, a);
  await settle(1000);
  bet(b);
  await settle(PASS);
  assert.equal(fights(w.peer).length, 2, 'the robots fight already');
  falls(w, STEAM);
  await until(() => result(w, a) && result(w, b), 'both have the result');
  assert.equal(result(w, a, SPHERE) || result(w, b, SPHERE), false, 'the other robot stands');
  for (const f of [a, b]) await outAndIn(w, f);
  await settle(PASS * 3);
  assert.equal(fights(w.peer).length, 2, 'no second fight for either');
});

test('finding 1478: a stranger bets while a robot of somebody else\'s bet lies there: their fight begins when it stands again', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await placed(w, a);
  falls(w, STEAM);
  await until(() => result(w, a), 'the first bet has its result');
  assert.equal(result(w, b), false, 'and nobody else');
  await settle(11_000); // past the repeat window: their own order goes out
  bet(b);
  await settle(PASS * 2);
  const sent = fights(w.peer).length;
  await settle(PASS * 2);
  assert.equal(fights(w.peer).length, sent, 'nothing is said to a dead robot over and over');
  rises(w, STEAM);
  await until(() => fights(w.peer).length === sent + 2, 'their fight begins');
  falls(w, STEAM, 2);
  await until(() => result(w, b), 'their bet has its result');
});

test('finding 1478: a friend beside the bettor, and one who comes in late: no result, no fight of theirs', async (t) => {
  const w = await world(t), a = await w.join('Avis'), c = await w.join('Cyra'), d = await w.join('Dro');
  w.party(a, c, d);
  await w.walk(d, FAR);
  await placed(w, a);
  await w.walk(d, CELL);
  await settle(PASS * 2);
  await outAndIn(w, c);
  await settle(PASS * 2);
  assert.equal(fights(w.peer).length, 2, 'their coming and going starts nothing');
  falls(w, STEAM);
  await until(() => result(w, a), 'the bettor has the result');
  await settle(300);
  assert.deepEqual([result(w, c), result(w, d)], [false, false], 'finding 472: the friends can still bet themselves');
});

test('finding 1478: the robots fight for longer than two minutes: it is still the bettor\'s fight alone', async (t) => {
  const was = KillEffects.ORDER_MS;
  KillEffects.ORDER_MS = 2500; // the server forgot whose fight it was after this long, and everybody beside them had the result
  t.after(() => { KillEffects.ORDER_MS = was; });
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, c);
  await placed(w, a);
  await settle(6000);
  falls(w, STEAM);
  await until(() => result(w, a), 'the bettor has the result');
  await settle(300);
  assert.deepEqual([result(w, b), result(w, c)], [false, false], 'neither the stranger nor the friend');
  assert.equal(fights(w.peer).length, 2, 'said once');
});

test('finding 1478: a robot falls while the bettor is out of the house: one result, from one more fight', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await placed(w, a);
  await w.walk(a, FAR);
  falls(w, STEAM);
  await until(() => lies(w, STEAM), 'it falls');
  await settle(300);
  assert.equal(result(w, b), false, 'the stranger who watched has nothing of it');
  const had = result(w, a);
  await w.walk(a, CELL);
  await settle(PASS * 3);
  assert.equal(fights(w.peer).length, 2, 'nothing while it lies there');
  rises(w, STEAM);
  if (had) { await settle(PASS * 3); assert.equal(fights(w.peer).length, 2, 'they had their result'); return; }
  await until(() => fights(w.peer).length === 4, 'the fight they paid for');
});
