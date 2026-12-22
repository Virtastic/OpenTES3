// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (checked, no defect): a quest script's AiTravel and Resurrect on an actor who is in somebody's private fight. Retail's one NPC who is
// fought, called off, sent away and fought again is Hroldar the Strange (HroldarScript, CO_2); the actors that rise are finding
// 630's. Whose body does the order reach, and what do a friend and a stranger see?
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', SCRIPT = 'hroldarscript';
const REFS = { [CELL]: { 'c:50:0': { id: 'hroldar the strange', stages: ['co_2:10'], ops: ['aitravel', 'disable', 'enable', 'move', 'startcombat', 'resurrect'] } } };
const world = (t: test.TestContext) => groupWorld(t, { sharing: { scriptClasses: true } }, REFS, { 'script-classes.json': { [SCRIPT]: { run: 'client' } } });
const order = (f: Friend, kind: string, args: Record<string, string | number | boolean> = {}): void =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind, args: { ...args, order: true }, script: SCRIPT });
const fact = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t;
const phase = (w: GroupWorld, f: Friend) => w.server.world.variantRouteFor(f.me, CELL, X);
const orders = (w: GroupWorld, kind: string) => eventsOf(w.peer, 'ScriptOrder').filter((o) => o['kind'] === kind);
const HOME = { x: 4500, y: 4300, z: 10 };
const travel = { package: 'travel', ...HOME };
const done = (f: Friend) => eventsOf(f.c, 'ActorAI').filter((b) => b['done'] === true).length;
async function fight(w: GroupWorld, f: Friend): Promise<string> {
  order(f, 'combat', { on: true, target: 'player' });
  await until(() => fact(w, f) === 'forked', `${f.name}'s own fight`);
  await settle(200);
  return phase(w, f)!;
}

test('called off and sent away in the fight: the copy walks, its player hears that it arrived, a stranger nothing', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra'), s = await w.join('Stranger');
  w.party(a, c);
  await settle(300);
  const K = await fight(w, a);
  assert.equal(phase(w, c), K, 'the friend is in it');
  w.peer.inbox.events.length = 0;
  for (const f of [a, c]) { order(f, 'combat', { on: false }); order(f, 'ai', travel); } // both games run his script
  await until(() => orders(w, 'ai').length > 0, 'the walk is ordered');
  await settle(300);
  assert.deepEqual(orders(w, 'ai').map((o) => o['vphase']), [K], 'one walk, for the copy');
  assert.ok(orders(w, 'combat').length > 0 && orders(w, 'combat').every((o) => o['vphase'] === K), 'the copy is called off');
  for (const f of [a, c, s]) f.c.inbox.events.length = 0;
  w.peer.sendEvent('ActorAI', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, vphase: K, done: true });
  await until(() => done(a) > 0, 'GetAiPackageDone');
  await settle(200);
  assert.equal(done(c), 1, 'the friend\'s game hears it too');
  assert.equal(done(s), 0, 'nobody walked in the stranger\'s world');
  // ...and he can be fought again: the same body.
  order(a, 'combat', { on: true, target: 'player' });
  await settle(400);
  assert.equal(phase(w, a), K);
  assert.equal(w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live').length, 1);
});

test('a stranger\'s script sends him away while he is in my fight: theirs walks, mine fights on', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), s = await w.join('Stranger');
  const K = await fight(w, a);
  w.peer.inbox.events.length = 0;
  order(s, 'ai', travel);
  await until(() => orders(w, 'ai').length > 0, 'the walk');
  const S = phase(w, s);
  assert.ok(S !== undefined && S !== K, 'the stranger has one of their own for it (finding 1360)');
  assert.deepEqual(orders(w, 'ai').map((o) => o['vphase']), [S], 'which walks');
  assert.equal(fact(w, a), 'forked');
  assert.equal(phase(w, a), K);
  // The copy's own walk is another body's: the same order from A is no repeat of the stranger's.
  order(a, 'ai', travel);
  await until(() => orders(w, 'ai').length === 2, 'A\'s own walks when A\'s script says so');
  assert.equal(orders(w, 'ai')[1]!['vphase'], K);
});

test('a stranger\'s dead one rises while he is in my fight: a body of their own, my fight and its wounds stay', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), s = await w.join('Stranger');
  const S1 = await fight(w, s);
  w.copyDies(S1, 50, s, 'hroldar the strange');
  await until(() => fact(w, s) === 'dead', 'dead for the stranger');
  const K = await fight(w, a);
  w.peer.sendEvent('ActorStatsDynamic', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, vphase: K, hp: { c: 41, b: 100 }, mp: { c: 0, b: 0 }, ft: { c: 0, b: 0 } });
  await settle(200);
  w.peer.inbox.events.length = 0;
  order(s, 'resurrect');
  await until(() => fact(w, s) === 'forked', 'risen for the stranger');
  await settle(300);
  const mine = w.server.world.variants.get(CELL, X, K);
  assert.equal(mine?.state, 'live');
  assert.equal(mine?.stats?.hp?.c, 41);
  assert.notEqual(phase(w, s), K, 'not my copy');
  assert.equal(orders(w, 'resurrect').some((o) => o['vphase'] === K || o['vphase'] === undefined), false, 'no order to my copy, nor to the shared one');
  // My script's Resurrect while he still stands changes nothing.
  order(a, 'resurrect');
  await settle(300);
  assert.equal(phase(w, a), K);
  assert.equal(w.server.world.variants.get(CELL, X, K)?.stats?.hp?.c, 41);
});

test('dead in a party\'s fight and risen by the script: one body again for both, and the second death counts for both', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  w.copyDies(await fight(w, a), 50, a, 'hroldar the strange');
  await until(() => fact(w, a) === 'dead' && fact(w, c) === 'dead', 'dead for both');
  order(c, 'resurrect'); order(a, 'resurrect');
  await until(() => fact(w, a) === 'forked' && fact(w, c) === 'forked', 'risen for both');
  const K = phase(w, a)!;
  assert.equal(phase(w, c), K);
  assert.equal(w.server.world.variants.inCell(CELL).filter((v) => v.state === 'live').length, 1);
  w.copyDies(K, 50, c, 'hroldar the strange');
  await until(() => fact(w, a) === 'dead' && fact(w, c) === 'dead', 'and dead again');
  const body = (f: Friend): Body | undefined => eventsOf(f.c, 'WorldKillCount').filter((b) => b['refId'] === 'hroldar the strange').pop();
  // The server knows it first; what it says to each player is still on its way.
  await until(() => [a, c].every((f) => body(f)?.['count'] === 2), 'the second death counts for both');
});
