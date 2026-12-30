// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2260: KARROD, PAID TO LOSE, FOUGHT AT FULL STRENGTH. karrodScript gives its orders once, to the one Karrod
// everybody sees; the duel is with a private copy made from his record, at the first fight and after every death or reload.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { madeOrder, noteMade, withMade, type MadeOf, type MadeOrder } from '../src/core/scriptmade';
import { VariantRegistry } from '../src/phase/variants';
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
const LESS = ['shortblade -20', 'spell regenerate [ability] false', 'strength -40'];
const WEAK = ['health -100', ...LESS]; // OT3-3405: with what the bargain takes from his health, on their copy only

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
  await until(() => told(w, undefined).length === 3, 'the one Karrod heard it');
  assert.deepEqual(told(w, await duel(w, a)), WEAK, 'the first fight');
  assert.deepEqual(told(w, undefined), LESS, 'nothing is taken from the health of the one everybody sees');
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
  await until(() => told(w, undefined).length === 3, 'the one Karrod heard it');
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
  await until(() => told(w, phase).length === 6, 'given back');
  const made = w.server.playerStore.getCached(a.charId)?.madeOf?.[X];
  assert.deepEqual(made?.map((m) => m.args['stat'] ?? m.kind), ['health', 'spell']);
  order(a, 'stat', { stat: 'health', op: 'set', value: 634 });
  await until(() => w.server.playerStore.getCached(a.charId)?.madeOf?.[X]?.length === 1, 'his health too');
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
  assert.deepEqual(told(w, phase), LESS);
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

/** The simulator dies in the middle of it (`gap`: what is done until the next one is there), and the next one takes the cell. */
let restarts = 0;
async function restart(t: TestContext, w: GroupWorld, gap?: () => Promise<void>): Promise<void> {
  w.server.world.simExpected = () => true;
  w.peer.close();
  await until(() => w.server.world.holderOf(CELL) === undefined, 'it is gone');
  await gap?.();
  w.peer = await TestClient.simPeer(w.server.port, 'peer-secret-1', `simpeer-next${++restarts}`);
  t.after(() => w.peer.close());
  w.peer.sendCellChange(CELL, 4096, 4096, 0);
  await until(() => w.server.world.holderOf(CELL) !== undefined, 'the next one has the cell');
  await settle(500);
}

test('OT3-3405: the simulator restarts in the middle of the duel: the next one makes him as weak, once', async (t) => {
  const w = await world(t), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  await bribe(a);
  const phase = await duel(w, a);
  assert.deepEqual(told(w, phase), WEAK);
  await restart(t, w);
  assert.equal(live(w)[0]?.phase, phase, 'the duel goes on');
  assert.deepEqual(told(w, phase), WEAK, 'and he is as he was paid to be');
  w.peer.sendEvent('ResyncRequest', { cellKey: CELL }); // the same simulator reads the cell again: it has him
  mod(c, 'shortblade', -20); mod(c, 'strength', -40);  // and a friend who pays now does not take it from him twice
  await settle(800);
  assert.deepEqual(told(w, phase), WEAK, 'once');
  mod(a, 'strength', 40);
  await until(() => told(w, phase).includes('strength 40'), 'and it can still be given back');
});

test('OT3-3405: a stranger\'s opponent stays at full strength; whoever pays while no simulator is up gets it from the next one, once', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  const phase = await duel(w, a);
  await restart(t, w);
  assert.deepEqual(told(w, phase), [], 'nobody paid');
  await restart(t, w, async () => {
    mod(a, 'shortblade', -20); mod(a, 'strength', -40); order(a, 'spell', { spell: 'regenerate [ability]', added: false });
    await settle(300);
  });
  assert.deepEqual([...new Set(told(w, phase))], LESS);
  for (let i = 0; i < 3; i++) { w.server.world.sweepOrders(); await settle(1200); } // what was said into the gap (finding 2001) comes too
  assert.deepEqual(told(w, phase).filter((x) => !x.startsWith('spell')), LESS.filter((x) => !x.startsWith('spell')), 'no number is taken twice');
});

/** The same simulator lets the cell go, and takes it again: by the server's own pass (server.ts simPeerPass), as in the game. Its body walking away
 *  lets go of no cell somebody stands in. */
const simulator = (w: GroupWorld) => w.server.roster.systemsInWorld()[0]!;
async function letGo(w: GroupWorld): Promise<void> {
  w.server.world.authorityLeave(simulator(w).id, CELL, true);
  await until(() => w.server.world.holderOf(CELL) === undefined, 'let go');
}
async function takeAgain(w: GroupWorld): Promise<void> {
  w.server.world.authorityEnter(simulator(w), CELL);
  await until(() => w.server.world.holderOf(CELL) === simulator(w).id, 'taken again');
}

test('OT3-3405: the same simulator lets the cell go and takes it again: what they made of him is given again, for a new body only', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  w.server.world.simExpected = () => true;
  await bribe(a);
  const phase = await duel(w, a);
  const made = () => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['vphase'] === phase && e['made'] !== undefined).map((e) => `${e['made']} ${e['again'] === true}`);
  const first = made();
  assert.equal(first.length, 4); assert.equal(new Set(first).size, 1); assert.match(first[0]!, / false$/);
  await letGo(w);
  await takeAgain(w);
  await settle(500);
  assert.equal(live(w)[0]?.phase, phase);
  const then = made().slice(4);
  assert.equal(then.length, 4); assert.equal(new Set(then).size, 1); assert.match(then[0]!, / true$/, 'a body that has stayed leaves it (scriptorders.lua)');
  assert.notEqual(then[0]!.split(' ')[0], first[0]!.split(' ')[0]);
});

for (const stays of [true, false]) test(`OT3-3405: they pay while the simulator has let the cell go, and ${stays ? 'his body stayed: he hears it, once' : 'he is built anew: it is in what he is given'}`, async (t) => {
  const w = await world(t), a = await w.join('Avis');
  w.server.world.simExpected = () => true;
  mod(a, 'shortblade', -20);
  const phase = await duel(w, a);
  assert.deepEqual(told(w, phase), ['shortblade -20']);
  await letGo(w);
  mod(a, 'strength', -40);
  await settle(300);
  await takeAgain(w);
  await settle(500);
  const all = () => eventsOf(w.peer, 'ScriptOrder').filter((e) => e['vphase'] === phase && e['kind'] === 'stat');
  const given = all().filter((e) => e['again'] === true && e['made'] !== undefined);
  assert.equal(given.length, 2, 'both in one giving');
  const from = all().length;
  const say = () => w.peer.sendEvent('ActorMadeStays', { cellKey: CELL, ref: contentRef(50), vphase: phase, made: Number(given[0]!['made']) });
  if (stays) { say(); say(); }
  for (let i = 0; i < 4; i++) { w.server.world.sweepOrders(); await settle(1200); }
  mod(a, 'strength', -40); mod(a, 'shortblade', -20); // his script says them again
  await settle(800);
  assert.deepEqual(all().slice(from).map((e) => { const x = e['args'] as Record<string, unknown>; return `${x['stat']} ${x['value']} ${e['made'] === undefined}`; }),
    stays ? ['strength -40 true'] : []);
});

test('OT3-3405: a copy that stands up again with the bars it had is not made weaker by them once more, by nobody', async (t) => {
  const w = await world(t), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, c);
  await settle(300);
  await bribe(a);
  const phase = await duel(w, a);
  assert.deepEqual(told(w, phase), WEAK);
  w.server.world.variants.noteStats(CELL, X, phase, { hp: { c: 400, b: 534 } });
  await restart(t, w);
  assert.deepEqual(told(w, phase), LESS, 'the bars are in what the copy is built with');
  mod(c, 'health', -100);
  await settle(800);
  assert.deepEqual(told(w, phase), LESS, 'and a friend who pays now takes nothing more');
});

/** His health in a copy as the simulator builds it: what the server asks for, with each order about it done once. */
const health = (w: GroupWorld, from: number): { c: number; b: number } | undefined => {
  const v = live(w)[0], hp = v?.stats?.hp;
  if (!v || !hp) return undefined;
  const by = eventsOf(w.peer, 'ScriptOrder').slice(from).filter((e) => e['vphase'] === v.phase && e['kind'] === 'stat')
    .map((e) => e['args'] as { stat: string; value: number }).filter((a) => a.stat === 'health').reduce((n, a) => n + a.value, 0);
  return { c: hp.c + by, b: hp.b + by };
};
/** The simulator reports it, the server's pass sees it, they walk off and are back within the five minutes: what he has then. */
async function backWithin(w: GroupWorld, f: Friend, hp: { c: number; b: number }): Promise<{ c: number; b: number } | undefined> {
  w.server.world.variants.noteStats(CELL, X, live(w)[0]!.phase, { hp });
  w.server.forks.sweep();
  await w.walk(f, FAR);
  await gone(w);
  const from = eventsOf(w.peer, 'ScriptOrder').length;
  await w.walk(f, CELL);
  await until(() => live(w).length === 1, 'he is back at them');
  await settle(300);
  return health(w, from);
}

test('OT3-3405: whoever leaves the duel and is back in time meets him as they left him, not weaker by the bargain each time', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await bribe(a);
  await duel(w, a);
  assert.deepEqual(await backWithin(w, a, { c: 300, b: 534 }), { c: 300, b: 534 }, 'the first time');
  assert.deepEqual(await backWithin(w, a, { c: 250, b: 534 }), { c: 250, b: 534 }, 'and the next');
});

test('OT3-3405: whoever pays between two rounds of the duel gets what they paid for from the wounded one too', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  const phase = await duel(w, a);
  w.server.world.variants.noteStats(CELL, X, phase, { hp: { c: 300, b: 634 } });
  w.server.forks.sweep();
  await w.walk(a, FAR);
  await gone(w);
  w.server.playerStore.update(a.charId, (d) => { d.madeOf = { [X]: [
    { kind: 'stat', args: { stat: 'strength', op: 'mod', value: -40 }, script: HIS }, { kind: 'stat', args: { stat: 'health', op: 'mod', value: -100 }, script: HIS }] }; });
  const from = eventsOf(w.peer, 'ScriptOrder').length;
  await w.walk(a, CELL);
  await until(() => live(w).length === 1, 'he is back at them');
  await settle(300);
  assert.deepEqual(health(w, from), { c: 200, b: 534 });
});

test('OT3-3405: a simulator restarts after it has reported his health only: his fatigue is taken again, his health not', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await bribe(a); mod(a, 'fatigue', -50);
  const phase = await duel(w, a);
  assert.deepEqual(told(w, phase), ['fatigue -50', ...WEAK].sort());
  w.server.world.variants.noteStats(CELL, X, phase, { hp: { c: 400, b: 534 } });
  await restart(t, w);
  assert.deepEqual(told(w, phase), ['fatigue -50', ...LESS].sort());
});

test('OT3-3405: what the orders have taken of a copy\'s health: told and not done yet is not taken', () => {
  const r = new VariantRegistry(), hp = () => r.health(CELL, X, 'k');
  const v = r.request(CELL, X, 'k'); assert.ok(v.ok);
  assert.equal(hp(), undefined);
  r.noteStats(CELL, X, 'k', { hp: { c: 400, b: 634 } }, true);
  v.variant.taken = new Map([['s|100', 100]]);
  assert.deepEqual(hp(), { c: 400, b: 634 }, 'asked for with that');
  assert.equal(v.variant.heard, undefined);
  r.noteStats(CELL, X, 'k', { hp: { c: 290, b: 534 } });
  assert.deepEqual(hp(), { c: 290, b: 534, taken: 100 });
  assert.deepEqual([...v.variant.heard!], ['hp']);
});

test('OT3-3405: which bars are kept: of somebody the same script weakens; a woman made too tired to stand is so for everybody who sees her', () => {
  const doc: { madeOf?: MadeOf } = {};
  const say = (stat: string, op: string, value: number, script = HIS) => noteMade(doc, (fn) => fn(doc), X, { kind: 'stat', cellKey: CELL, ref: contentRef(50) as never, args: { stat, op, value }, script }, () => false);
  const kept = () => (doc.madeOf?.[X] ?? []).map((m) => `${m.args['stat']} ${m.args['value']}`);
  assert.equal(say('fatigue', 'mod', -250, 'sacrificenordfemale'), false);
  assert.equal(say('health', 'mod', 100), false);
  say('strength', 'mod', -40);
  assert.equal(say('fatigue', 'mod', -250, 'sacrificenordfemale'), false, 'another script');
  assert.equal(say('health', 'mod', -100, '@dialogue:ra\'tesh'), false);
  assert.equal(say('health', 'mod', -100), true); assert.equal(say('health', 'mod', -100), false, 'said again');
  assert.equal(say('health', 'mod', 500), false, 'raised again (Resurrect, ModHealth 500): not what was taken');
  say('fatigue', 'mod', -100);
  assert.deepEqual(kept(), ['strength -40', 'health -100', 'fatigue -100']);
  say('health', 'mod', 100); say('fatigue', 'set', 631);
  assert.deepEqual(kept(), ['strength -40']);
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
