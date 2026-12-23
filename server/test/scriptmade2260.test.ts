// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2260: KARROD, PAID TO LOSE, FOUGHT AT FULL STRENGTH. karrodScript gives its orders once, to the one Karrod
// everybody sees; the duel is with a private copy made from his record, at the first fight and after every death or reload.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { madeOrder, noteMade, withMade, type MadeOf, type MadeOrder } from '../src/core/scriptmade';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', FAR = '6,6', DUEL = 'karrodmovement', HIS = 'karrodscript';
const world = (t: TestContext, again?: string): Promise<GroupWorld> => groupWorld(t, { sharing: { scriptClasses: true } },
  { [CELL]: { 'c:50:0': { id: 'karrod', stages: ['tr_champion'], ops: ['startcombat'] } } },
  { 'script-classes.json': Object.fromEntries([DUEL, HIS].map((s) => [s, { run: 'client', why: ['reads-player'], attachedTo: s === HIS ? ['karrod'] : [],
    analysis: { journalRead: ['tr_champion'], refWrites: ['startcombat'] } }])) }, again);
const live = (w: GroupWorld) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === X && v.state === 'live');
const order = (f: { c: TestClient }, kind: string, args: Record<string, unknown>, script = HIS) =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(50), cellKey: CELL, kind, args: { ...args, order: true }, script });
const mod = (f: Friend, stat: string, value: number) => order(f, 'stat', { stat, op: 'mod', value });
/** What the simulator was told of one copy of him, the fight aside. */
const told = (w: GroupWorld, phase: string | undefined) => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['vphase'] === phase && e['kind'] !== 'combat')
  .map((e) => { const a = e['args'] as Record<string, unknown>; return e['kind'] === 'stat' ? `${a['stat']} ${a['value']}` : `${e['kind']} ${a['spell']} ${a['added']}`; }).sort();
const WEAK = ['shortblade -20', 'spell regenerate [ability] false', 'strength -40'];

async function bribe(f: Friend): Promise<void> {
  mod(f, 'shortblade', -20); mod(f, 'strength', -40); mod(f, 'health', -100);
  order(f, 'spell', { spell: 'regenerate [ability]', added: false });
}
async function duel(w: GroupWorld, f: Friend): Promise<string> {
  w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})['tr_champion'] = 70; });
  order(f, 'combat', { on: true, target: 'player' }, DUEL);
  await until(() => live(w).length === 1, 'the duel');
  await settle(300);
  return live(w)[0]!.phase;
}
const gone = (w: GroupWorld) => until(() => live(w).length === 0 && w.server.forks.size === 0, 'his copy goes with them');

test('finding 2260: he fights as weak as he was paid to be, the first time, after leaving and after a reload', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await bribe(a);
  await until(() => told(w, undefined).length === 4, 'the one Karrod heard it');
  assert.deepEqual(told(w, await duel(w, a)), WEAK, 'the first fight; his bars come from the body he is made of');
  await w.walk(a, FAR); // as the respawn does
  await gone(w);
  await w.walk(a, CELL);
  await until(() => live(w).length === 1, 'he is back at them');
  await settle(300);
  assert.deepEqual(told(w, live(w)[0]!.phase), WEAK, 'after a death');
  a.c.close();
  await gone(w);
  const back = await TestClient.connect(w.server.port);
  t.after(() => back.close());
  await back.joinExisting('Avis');
  back.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => live(w).length === 1, 'the duel goes on');
  await settle(300);
  assert.deepEqual(told(w, live(w)[0]!.phase), WEAK, 'after a reload');
});

test('finding 2260: a stranger who paid nothing gets him at full strength; the second to pay gets what they paid for', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  await bribe(a);
  await until(() => told(w, undefined).length === 4, 'the one Karrod heard it');
  assert.deepEqual(told(w, await duel(w, b)), [], 'the stranger');
  await w.walk(b, FAR);
  await gone(w);
  await settle(300);
  const c = await w.join('Cyra');
  await bribe(c); // the one Karrod has it already: not told again
  await settle(1500);
  assert.deepEqual(told(w, await duel(w, c)), WEAK, 'the second');
});

test('finding 2260: what his script gives back at the end is not taken again', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await bribe(a);
  const phase = await duel(w, a);
  mod(a, 'shortblade', 20); mod(a, 'strength', 40);
  await until(() => told(w, phase).length === 5, 'given back');
  const made = w.server.playerStore.getCached(a.charId)?.madeOf?.[X];
  assert.deepEqual(made?.map((m) => m.kind), ['spell']);
});

test('finding 2260: a friend who joins, and the simulator restart in between', async (t) => {
  const before = await world(t), a = await before.join('Avis');
  await bribe(a);
  await settle(500);
  await before.stop();
  const w = await world(t, before.dataDir), back = await w.join('Avis', true), c = await w.join('Cyra');
  w.party(back, c);
  await settle(300);
  const phase = await duel(w, c); // the friend begins it, and paid nothing
  assert.equal(w.server.world.variantRouteFor(back.me, CELL, X), phase, 'one fight');
  assert.deepEqual(told(w, phase), WEAK, 'the one who paid is in it');
});

test('finding 2260: both friends paid before the duel: he is weakened once', async (t) => {
  const w = await world(t), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  await bribe(a); await bribe(c);
  await settle(500);
  const phase = await duel(w, a);
  assert.equal(w.server.world.variantRouteFor(c.me, CELL, X), phase, 'the friend is in it');
  assert.deepEqual(told(w, phase), WEAK);
});

test('finding 2260: only the friend pays, and after the duel has begun: he is weakened once, there and then', async (t) => {
  const w = await world(t), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  const phase = await duel(w, a);
  assert.deepEqual(told(w, phase), [], 'nobody paid');
  mod(c, 'shortblade', -20); mod(c, 'strength', -40); order(c, 'spell', { spell: 'regenerate [ability]', added: false });
  await until(() => told(w, phase).length >= 3, 'the friend paid');
  await settle(500);
  assert.deepEqual(told(w, phase), WEAK);
});

test('finding 2260: a friend who pays while the duel is on does not take it from him twice', async (t) => {
  const w = await world(t), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  await bribe(a);
  const phase = await duel(w, a);
  assert.equal(w.server.world.variantRouteFor(c.me, CELL, X), phase, 'the friend is in it');
  mod(c, 'shortblade', -20); mod(c, 'strength', -40);
  await settle(1000);
  assert.deepEqual(told(w, phase), WEAK);
  mod(a, 'strength', 40);
  await until(() => told(w, phase).includes('strength 40'), 'and it can still be given back');
});

test('finding 2260: the list', () => {
  const O = (kind: string, args: Record<string, string | number | boolean>, script = 's') => madeOrder(kind, args, script)!;
  const m = (stat: string, value: number, op = 'mod') => O('stat', { stat, op, value });
  const run = (...os: MadeOrder[]) => os.reduce<readonly MadeOrder[]>(withMade, []).map((o) => Object.values(o.args).join(' '));
  assert.deepEqual(run(m('speed', -30), m('speed', -30)), ['speed mod -30'], 'said twice');
  assert.deepEqual(run(m('speed', -30), m('speed', 30)), []);
  assert.deepEqual(run(m('speed', -30), m('speed', 60, 'set')), ['speed set 60']);
  assert.deepEqual(run(O('werewolf', { on: true }), O('werewolf', { on: false })), []);
  assert.deepEqual(run(O('spell', { spell: 'A', added: false }), O('spell', { spell: 'a', added: true })), []);
  assert.equal(madeOrder('stat', { stat: 'health', op: 'mod', value: -100 }, 's'), undefined, 'the bars come with the body');
  assert.equal(madeOrder('stat', { stat: 'speed', op: 'mod', value: -10 }, '@dialogue:x'), undefined, 'a line can be said again');
  assert.equal(madeOrder('aisetting', { setting: 'fight', op: 'set', value: 100 }, 's'), undefined);
});

test('finding 2260: a visit to the vampires between the bribe and the duel does not push him out; the dead make room', () => {
  const doc: { madeOf?: MadeOf } = {}, dead = new Set<string>();
  const note = (k: string): boolean => noteMade(doc, (fn) => fn(doc), k,
    { kind: 'stat', cellKey: CELL, ref: contentRef(50) as never, args: { stat: 'restoration', op: 'mod', value: 75 }, script: 's' } as never, (r) => dead.has(r));
  note(X);
  for (let i = 0; i < 23; i++) note(`c:${900 + i}:0`);
  assert.equal(doc.madeOf?.[X]?.length, 1, 'three clans seen, nobody killed');
  assert.equal(Object.keys(doc.madeOf!).length, 24);
  for (let i = 0; i < 22; i++) dead.add(`c:${900 + i}:0`);
  note('c:990:0');
  assert.deepEqual(Object.keys(doc.madeOf!).sort(), [X, 'c:922:0', 'c:990:0'].sort(), 'whoever is dead for them');
  for (let i = 0; i < 200; i++) note(`c:${2000 + i}:0`);
  assert.equal(Object.keys(doc.madeOf!).length, 64, 'bounded');
});
