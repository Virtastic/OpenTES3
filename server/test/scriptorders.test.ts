// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-291: a client-class script's order on a peer-owned actor (AiFollow, StartCombat, Cast,
// SetFight, SetHealth ...) reaches the holder as ScriptOrder {kind, ref, cellKey, args, by},
// validated, deduped and rate-bounded; "player" is always the reporter.

import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import { ScriptOrders, orderArgsOk, argSig, storyConflictOf, type ScriptOrderDeps, type OrderInput } from '../src/core/scriptorders';
import type { Player } from '../src/core/players';
import type { ObjRef } from '../src/proto/ref';
import type { JsLike } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ContentTable } from '../src/core/content-table';
import { GreetOwners } from '../src/core/greetowners';
import { SCRIPT_EFFECT_KINDS, scriptEffectArgsOk } from '../src/core/worldstate';

// ------------------------------------------------------------------ unit: the rules

interface Sent { name: string; body: Record<string, JsLike> }
function fakePlayer(id: number, name: string, cellKey = '0,0', system = false): Player & { sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    id, name, charId: `char-${name}`, cellKey, system, sent,
    peer: { sendEvent: (n: string, b: Record<string, JsLike>) => { sent.push({ name: n, body: b }); } },
  } as unknown as Player & { sent: Sent[] };
}
const REF: ObjRef = { kind: 'ref', index: 4242, contentFile: 0, key: 'c:4242:0' };
const REF2: ObjRef = { kind: 'ref', index: 4243, contentFile: 0, key: 'c:4243:0' };

function rig(opts: { holder?: number; absent?: Set<string>; owned?: Map<string, string>; fork?: ScriptOrderDeps['forkForCombat']; vphase?: () => string | undefined; extra?: Partial<ScriptOrderDeps> } = {}) {
  const peer = fakePlayer(1, 'simpeer', '0,0', true);
  const players = new Map<number, Player & { sent: Sent[] }>([[1, peer]]);
  let clock = 1_000_000;
  const owned = opts.owned ?? new Map<string, string>(); // refKey -> charId (the follower arbitration)
  const deps: ScriptOrderDeps = {
    holderOf: () => (opts.holder === undefined ? 1 : opts.holder < 0 ? undefined : opts.holder),
    player: (id) => players.get(id),
    phaseRefused: (p, _n, _c, refKey) => opts.absent?.has(`${p.charId}|${refKey}`) === true,
    claimFollow: async (p, ref) => {
      const o = owned.get(ref.key);
      if (o && o !== p.charId) return 'owned';
      owned.set(ref.key, p.charId);
      return 'ok';
    },
    now: () => clock,
    ...(opts.fork ? { forkForCombat: opts.fork } : {}),
    ...(opts.vphase ? { variantRoute: opts.vphase } : {}),
    ...(opts.extra ?? {}),
  };
  const orders = new ScriptOrders(deps);
  const add = (id: number, name: string, cellKey = '0,0') => { const p = fakePlayer(id, name, cellKey); players.set(id, p); return p; };
  const tick = (ms: number) => { clock += ms; };
  const toPeer = () => peer.sent.filter((s) => s.name === 'ScriptOrder');
  return { orders, peer, add, tick, toPeer, owned, players };
}
const o = (kind: string, args: Record<string, JsLike>, ref: ObjRef = REF, script = 'ambushscript'): OrderInput =>
  ({ kind, cellKey: '0,0', ref, args: { ...args, order: true }, script });

test('ScriptOrders: forwarded to the holder with by = the reporter, never the order flag', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, o('combat', { on: true, target: 'player' })), 'forwarded');
  const sent = r.toPeer();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.body, {
    ref: { __refnum: { index: 4242, contentFile: 0 } }, cellKey: '0,0', kind: 'combat',
    args: { on: true, target: 'player' }, by: 7, script: 'ambushscript',
  });
});

test('ScriptOrders: OT3-358 a scripted StartCombat forks a story NPC first and reaches the copy', async () => {
  let forked = false;
  const r = rig({ fork: () => { forked = true; return 'forked'; }, vphase: () => (forked ? 'fk1' : undefined) });
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, o('combat', { on: true, target: 'player' })), 'forwarded');
  assert.equal(r.toPeer()[0]!.body.vphase, 'fk1');
  // capped / unlicensed: the shared original is never ordered into the fight
  const c = rig({ fork: () => 'capped' });
  assert.equal(await c.orders.handle(c.add(8, 'Bo'), o('combat', { on: true, target: 'player' })), 'fork_refused');
  assert.equal(c.toPeer().length, 0);
  // not forkable: the shared actor, as before
  const n = rig({ fork: () => 'not_forkable' });
  assert.equal(await n.orders.handle(n.add(9, 'Cy'), o('combat', { on: true, target: 'player' })), 'forwarded');
});

test('ScriptOrders: reach, holder, phase, peer and unknown kinds are refused and counted', async () => {
  const before = (k: string, res: string) => metrics.scriptOrders.get({ kind: k, result: res }) ?? 0;
  const b0 = { far: before('cast', 'out_of_reach'), unk: before('unknown', 'unknown'), ph: before('ai', 'absent_in_phase') };
  const r = rig({ absent: new Set(['char-Brannoc|c:4242:0']) });
  const far = r.add(8, 'Faraway', '20,20');
  assert.equal(await r.orders.handle(far, o('cast', { spell: 'fireball', target: 'player' })), 'early', 'finding 2462: the page may say its cell a frame later');
  assert.equal(await r.orders.handle(far, o('cast', { spell: 'fireball', target: 'player' }), false, true), 'out_of_reach', 'it did not');
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, o('teleport', {})), 'unknown');
  const b = r.add(9, 'Brannoc');
  assert.equal(await r.orders.handle(b, o('ai', { package: 'travel', x: 100, y: 100, z: 0 })), 'absent_in_phase');
  assert.equal(await r.orders.handle(r.peer, o('combat', { on: true, target: 'player' })), 'peer', 'the peer never orders');
  assert.equal(r.toPeer().length, 0);
  assert.equal(before('cast', 'out_of_reach') - b0.far, 1);
  assert.equal(before('unknown', 'unknown') - b0.unk, 1);
  assert.equal(before('ai', 'absent_in_phase') - b0.ph, 1);

  const none = rig({ holder: -1 });
  assert.equal(await none.orders.handle(none.add(7, 'Avis'), o('resurrect', {})), 'no_holder');
  const own = rig({ holder: 7 });
  assert.equal(await own.orders.handle(own.add(7, 'Avis'), o('resurrect', {})), 'own_holder');
});

test("ScriptOrders: finding 065 (s1343) Ra'tesh's bribe and the duel's restore -- fourteen stat orders on Karrod -- all reach the peer", async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const bribe: Array<[string, number]> = [['shortblade', -20], ['block', -20], ['mediumarmor', -20], ['strength', -40], ['speed', -30], ['health', -100], ['fatigue', -100]];
  const results: string[] = [];
  for (const [stat, v] of bribe) results.push(await r.orders.handle(a, o('stat', { op: 'mod', stat, value: v }, REF, 'karrodScript')));
  r.tick(20_000); // the duel
  for (const [stat, v] of bribe) results.push(await r.orders.handle(a, o('stat', { op: 'mod', stat, value: -v }, REF, 'karrodScript')));
  assert.deepEqual(results, Array(14).fill('forwarded'), 'every stat of the bribe and of the restore is ordered');
  assert.equal(r.toPeer().length, 14);
  // One stat still has its own bound.
  const results2: string[] = [];
  for (let i = 0; i < ScriptOrders.MAX_PER_REF_KIND_PER_MIN + 1; i++) {
    r.tick(10);
    results2.push(await r.orders.handle(a, o('stat', { op: 'mod', stat: 'speed', value: i + 1 }, REF, 'karrodScript')));
  }
  assert.equal(results2.at(-1), 'rate', 'one stat ordered past its own bound');
});

test('ScriptOrders: finding 124 a clan vampire\'s ModRestoration 75 (Vampire_Aundae `done`) is the actor\'s one-shot, not each client\'s', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const b = r.add(8, 'Brin');
  const res = o('stat', { op: 'mod', stat: 'restoration', value: 75 }, REF, 'Vampire_Aundae');
  assert.equal(await r.orders.handle(a, res), 'forwarded', 'the first client to see her');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, res), 'mod_applied', 'a friend\'s client arriving later: its local `done` was 0');
  r.tick(3_600_000);
  assert.equal(await r.orders.handle(a, res), 'mod_applied', 'A\'s relog (a fresh client, `done` 0 again)');
  assert.equal(r.toPeer().length, 1, '+75 once, as in the single-player game');
  assert.equal(await r.orders.handle(a, o('stat', { op: 'mod', stat: 'restoration', value: 75 }, REF2, 'Vampire_Aundae')), 'forwarded', 'another vampire');
  // Her death forgets it: a respawned or resurrected actor takes it again.
  r.orders.forgetActor(REF.key);
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, res), 'forwarded', 'her next life');
  // Gedna Relvel (Plague_Gedna): two friends of one level arriving minutes apart boost her once.
  const g = (v: number) => o('stat', { op: 'mod', stat: 'health', value: v }, REF2, 'Plague_Gedna');
  assert.equal(await r.orders.handle(a, g(2000)), 'forwarded');
  r.tick(120_000);
  assert.equal(await r.orders.handle(b, g(2000)), 'mod_applied');
});

test('ScriptOrders: finding 1572 a risen spriggan has its resistances on the simulator, once however many are there, again at its next rising, and they never crowd out its Resurrect', async () => {
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brin');
  const res = (stat: string, value = 100, op = 'mod') => o('stat', { op, stat, value }, REF, 'colonyspriggan1');
  for (const s of ['resistpoison', 'resistparalysis', 'resistfire']) assert.equal(await r.orders.handle(a, res(s)), 'forwarded', s);
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, res('resistpoison')), 'mod_applied', 'the friend\'s page says the same');
  r.orders.forgetActor(REF.key);
  assert.equal(await r.orders.handle(a, res('resistpoison')), 'forwarded', 'the second rising');
  assert.ok(orderArgsOk('stat', res('resistpoison').args as never));
  for (const bad of [res('resistpoison', 101), res('resistpoison', 0.5), res('resistpoison', 50, 'set'), res('resisteverything')]) assert.ok(!orderArgsOk('stat', bad.args as never), JSON.stringify(bad.args));
  for (let i = 0; i < 80; i++) { await r.orders.handle(b, o('stat', { op: 'mod', stat: ['resistfire', 'resistfrost', 'resistshock', 'resistmagicka'][i % 4]!, value: 1 + i }, { kind: 'ref', key: `c:${100 + (i >> 2)}:1` } as ObjRef, 'spriggan')); }
  assert.equal(await r.orders.handle(b, o('resurrect', {}, REF2, 'spriggan')), 'forwarded', 'its rising is not refused for their number');
});

test('ScriptOrders: finding 1454 Gedna Relvel has the health the strongest visitor gives her, never the sum of all of them', async () => {
  const r = rig();
  const visit = async (id: number, level: number): Promise<void> => {
    const p = r.add(id, `Lv${level}`);
    for (const times of [100, 400, 300]) await r.orders.handle(p, o('stat', { op: 'mod', stat: 'health', value: times * level }, REF2, 'Plague_Gedna'));
    r.tick(600_000);
  };
  const given = () => r.toPeer().reduce((sum, s) => sum + Number((s.body.args as { value: number }).value), 0);
  await visit(7, 20);
  assert.equal(given(), 16_000, 'the first visitor: as in the single-player game');
  await visit(8, 10);
  assert.equal(given(), 16_000, 'a weaker one later adds nothing (8000 more before)');
  await visit(9, 25);
  assert.equal(given(), 20_000, 'a stronger one makes up the difference');
  await visit(7, 20); // a page that forgot it had done so
  assert.equal(given(), 20_000);
  r.orders.forgetActor(REF2.key);
  await visit(8, 10);
  assert.equal(given(), 28_000, 'her next life starts from her own health');
});

test('ScriptOrders: finding 125 ModFight and ModCurrent<stat> from a one-shot script are the actor\'s once; a dialogue line is not deduped', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const b = r.add(8, 'Brin');
  // clientScript: `"Audenian Valius"->ModFight 30` once each client sees bk_clientlist.
  const fight = o('aisetting', { op: 'mod', setting: 'fight', value: 30 }, REF, 'clientScript');
  assert.equal(await r.orders.handle(a, fight), 'forwarded', 'the first friend with the list');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, fight), 'mod_applied', 'a second friend: Audenian is +30 once, not +60');
  r.tick(3_600_000);
  assert.equal(await r.orders.handle(a, fight), 'mod_applied', 'a relog');
  // PlagueOrdBasement: `modcurrentfatigue -10000` under `knockedout`.
  const ko = o('stat', { op: 'modcurrent', stat: 'fatigue', value: -10000 }, REF2, 'PlagueOrdBasement');
  assert.equal(await r.orders.handle(a, ko), 'forwarded');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, ko), 'mod_applied');
  // An insult's ModFight 10 (a dialogue result) is the player's line each time, as in the single-player game.
  const insult = o('aisetting', { op: 'mod', setting: 'fight', value: 10 }, REF2, '@dialogue:12345');
  assert.equal(await r.orders.handle(a, insult), 'forwarded');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(a, insult), 'forwarded');
  // Set forms stay idempotent and outside the rule.
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, o('aisetting', { op: 'set', setting: 'fight', value: 90 }, REF, 'clientScript')), 'forwarded');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(a, o('aisetting', { op: 'set', setting: 'fight', value: 90 }, REF, 'clientScript')), 'forwarded');
  assert.equal(r.toPeer().length, 6);
});

test("ScriptOrders: finding 124 a weakening and its restore pair up -- the next briber's bribe and restore reach Karrod, a second concurrent bribe does not stack", async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const b = r.add(8, 'Brin');
  const k = (v: number) => o('stat', { op: 'mod', stat: 'strength', value: v }, REF, 'karrodScript');
  assert.equal(await r.orders.handle(a, k(-40)), 'forwarded', 'A\'s bribe');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, k(-40)), 'mod_applied', 'B\'s bribe while A\'s holds: Karrod is weakened once, not -80');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(a, k(40)), 'forwarded', 'A\'s restore after the duel');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, k(40)), 'mod_applied', 'B\'s restore: never above the record');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, k(-40)), 'forwarded', 'a later bribe works again');
  assert.equal(await r.orders.handle(b, k(40)), 'forwarded', 'and its restore');
});

test('ScriptOrders: a per-frame order is one order; repeats come back after the window; rate per ref per kind', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const combat = o('combat', { on: true, target: 'player' });
  assert.equal(await r.orders.handle(a, combat), 'forwarded');
  for (let i = 0; i < 59; i++) { r.tick(16); assert.equal(await r.orders.handle(a, combat), 'duplicate'); }
  assert.equal(r.toPeer().length, 1, 'sixty frames of StartCombat player = one order');
  r.tick(ScriptOrders.ORDER_REPEAT_MS);
  assert.equal(await r.orders.handle(a, combat), 'forwarded', 'after the window it may start the fight again');
  // Rate: distinct orders on one ref and kind, beyond MAX_PER_REF_KIND_PER_MIN a minute.
  const rr = rig();
  const c = rr.add(7, 'Avis');
  const results: string[] = [];
  for (let i = 0; i < ScriptOrders.MAX_PER_REF_KIND_PER_MIN + 2; i++) {
    rr.tick(10);
    results.push(await rr.orders.handle(c, o('stat', { op: 'mod', stat: 'fatigue', value: -(i + 1) })));
  }
  assert.equal(results.filter((x) => x === 'forwarded').length, ScriptOrders.MAX_PER_REF_KIND_PER_MIN);
  assert.equal(results.at(-1), 'rate');
  rr.tick(60_000);
  assert.equal(await rr.orders.handle(c, o('stat', { op: 'mod', stat: 'fatigue', value: -50 })), 'forwarded', 'the minute passes');
});

// Finding 634: trackerScript stops the Skaal's three hunters (AiWander 0) while the player is more than 500
// units behind and then gives them the SAME AiTravel again. Within ten seconds that was a repeat, and
// the script, which orders each leg once, waited for an arrival that never came.
const settled = (ms = 40) => new Promise((r) => setTimeout(r, ms));
test('finding 634: an order given again after a different one is no repeat; a flicker ends in the last one asked', async (t) => {
  const step = ScriptOrders.RETURN_SETTLE_MS;
  ScriptOrders.RETURN_SETTLE_MS = 5;
  t.after(() => { ScriptOrders.RETURN_SETTLE_MS = step; });
  const walk = o('ai', { package: 'travel', x: 100, y: 200, z: 0 }), stop = o('ai', { package: 'wander', range: 0, duration: 0 });
  const last = (r: ReturnType<typeof rig>) => (r.toPeer().at(-1)?.body['args'] as Record<string, JsLike> | undefined)?.['package'];

  const r = rig();
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, walk), 'forwarded');
  r.tick(4000);
  assert.equal(await r.orders.handle(a, stop), 'forwarded', 'too far behind: they wait');
  r.tick(2000);
  assert.equal(await r.orders.handle(a, walk), 'deferred', 'back beside them: the same leg again');
  assert.equal(await r.orders.handle(a, walk), 'duplicate', 'still one order, however often the script repeats it');
  await settled();
  assert.equal(r.toPeer().length, 3);
  assert.equal(last(r), 'travel', 'they walk on');

  // At 500 to 512 units the script stops and starts them every frame.
  const j = rig();
  const c = j.add(7, 'Avis');
  await j.orders.handle(c, walk);
  for (let i = 0; i < 21; i++) { j.tick(16); await j.orders.handle(c, i % 2 === 0 ? stop : walk); }
  await settled();
  assert.equal(last(j), 'wander', 'it ended stopped');
  assert.ok(j.toPeer().length <= 4, `a flicker is not a flood: ${j.toPeer().length}`);
  j.tick(300);
  await j.orders.handle(c, walk);
  await settled();
  assert.equal(last(j), 'travel', 'and started again');

  // A fight stopped and started again.
  const f = rig();
  const d = f.add(7, 'Avis');
  for (const [i, args] of [{ on: true, target: 'player' }, { on: false }, { on: true, target: 'player' }].entries()) {
    f.tick(1000);
    await f.orders.handle(d, o('combat', args as Record<string, JsLike>));
    await settled();
    assert.equal(f.toPeer().length, i + 1);
  }
});

test('finding 634: a friend\'s copy of the same script, a moment behind, still changes nothing', async (t) => {
  const step = ScriptOrders.RETURN_SETTLE_MS;
  ScriptOrders.RETURN_SETTLE_MS = 5;
  t.after(() => { ScriptOrders.RETURN_SETTLE_MS = step; });
  const leg = (x: number) => o('ai', { package: 'travel', x, y: 0, z: 0 }), stop = o('ai', { package: 'wander', range: 0, duration: 0 });
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brannoc');
  assert.equal(await r.orders.handle(a, leg(1)), 'forwarded');
  assert.equal(await r.orders.handle(b, leg(1)), 'idempotent');
  r.tick(1000);
  assert.equal(await r.orders.handle(a, stop), 'forwarded');
  r.tick(100);
  assert.equal(await r.orders.handle(a, leg(2)), 'forwarded');
  r.tick(500);
  assert.equal(await r.orders.handle(b, stop), 'idempotent', 'B is behind: A\'s stop came after B\'s last order');
  assert.equal(await r.orders.handle(b, leg(2)), 'idempotent');
  await settled();
  assert.equal(r.toPeer().length, 3);
  // The minute's bound holds a returning order back; it is not lost.
  const m = rig();
  const c = m.add(7, 'Avis');
  for (let i = 0; i < ScriptOrders.MAX_AI_PER_REF_PER_MIN; i++) { m.tick(10); assert.equal(await m.orders.handle(c, leg(i)), 'forwarded'); }
  assert.equal(await m.orders.handle(c, leg(0)), 'deferred');
  await settled();
  assert.equal(m.toPeer().length, ScriptOrders.MAX_AI_PER_REF_PER_MIN, 'over the bound: held');
  m.tick(60_000);
  await settled();
  assert.equal(m.toPeer().length, ScriptOrders.MAX_AI_PER_REF_PER_MIN + 1, 'sent once the minute allows');
  m.orders.close();
});

test('ScriptOrders: argument bounds -- no lethal SetHealth, casts at the player or self only, travel within two cells', async () => {
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'health', value: 0 }), false, 'SetHealth 0 is a kill, never an order');
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'health', value: 50 }), true);
  assert.equal(orderArgsOk('stat', { op: 'mod', stat: 'health', value: -20000 }), false);
  // Finding 065: attributes and skills are base-stat orders (set | mod, integers within 1000).
  assert.equal(orderArgsOk('stat', { op: 'mod', stat: 'strength', value: -40 }), true, 'karrodScript ModStrength -40');
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'agility', value: 5 }), true, "ColonyAssassin's Falco SetAgility 5");
  assert.equal(orderArgsOk('stat', { op: 'mod', stat: 'shortblade', value: -20 }), true);
  assert.equal(orderArgsOk('stat', { op: 'modcurrent', stat: 'strength', value: 5 }), false, 'no current for a base stat');
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'strength', value: -1 }), false);
  assert.equal(orderArgsOk('stat', { op: 'mod', stat: 'strength', value: 2000 }), false);
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'flying', value: 5 }), false);
  assert.equal(orderArgsOk('aisetting', { op: 'set', setting: 'fight', value: 100 }), true);
  assert.equal(orderArgsOk('aisetting', { op: 'set', setting: 'fight', value: 101 }), false);
  assert.equal(orderArgsOk('aisetting', { op: 'mod', setting: 'disposition', value: 1 }), false);
  assert.equal(orderArgsOk('cast', { spell: 'fireball', target: 'player' }), true);
  assert.equal(orderArgsOk('spell', { spell: 'x'.repeat(65) }), false);
  const r = rig();
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, o('cast', { spell: 'fireball', target: 'fargoth' })), 'target', 'never at another NPC');
  assert.equal(await r.orders.handle(a, o('cast', { spell: 'fireball' })), 'forwarded', 'ExplodeSpell: on itself');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 8192 * 5, y: 0, z: 0 })), 'bounds');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'wander', range: 50_000, x: 0, y: 0, z: 0 })), 'bounds');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'follow', x: 0, y: 0, z: 0 })), 'target', 'a follow names whom');
});

// (5) and (6) at the routing level.
test('ScriptOrders: two players near one ambush -> two orders, each naming its own player', async () => {
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brannoc');
  const combat = o('combat', { on: true, target: 'player' });
  assert.equal(await r.orders.handle(a, combat), 'forwarded');
  assert.equal(await r.orders.handle(b, combat), 'forwarded', 'player-relative: not the same order');
  assert.deepEqual(r.toPeer().map((s) => s.body.by), [7, 8]);
});

test('finding 2062: a sneaking walk is another order than an upright one to the same spot, and says so', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const leg = { package: 'travel', x: 100, y: 200, z: 0 };
  assert.equal(await r.orders.handle(a, o('ai', leg)), 'forwarded');
  assert.equal(await r.orders.handle(a, o('ai', { ...leg, sneak: true })), 'forwarded');
  assert.equal(scriptEffectArgsOk('ai', { ...leg, sneak: true }), true);
  assert.equal(scriptEffectArgsOk('ai', { ...leg, sneak: 'yes' }), false);
  assert.deepEqual(r.toPeer().map((s) => (s.body.args as { sneak?: boolean }).sneak), [undefined, true]);
});

test('finding 2680: a running walk is another order than a walk to the same spot, and says so', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const leg = { package: 'travel', x: 100, y: 200, z: 0 };
  assert.equal(await r.orders.handle(a, o('ai', leg)), 'forwarded');
  assert.equal(await r.orders.handle(a, o('ai', { ...leg, run: true })), 'forwarded');
  assert.equal(scriptEffectArgsOk('ai', { ...leg, run: true }), true);
  assert.equal(scriptEffectArgsOk('ai', { ...leg, run: 'yes' }), false);
  assert.deepEqual(r.toPeer().map((s) => (s.body.args as { run?: boolean }).run), [undefined, true]);
});

test('ScriptOrders: two copies sending one NPC to the same spot -> one walk', async () => {
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brannoc');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 1000.2, y: 2000, z: 5 })), 'forwarded');
  assert.equal(await r.orders.handle(b, o('ai', { package: 'travel', x: 1000.4, y: 2000, z: 5 })), 'idempotent');
  assert.equal(await r.orders.handle(b, o('ai', { package: 'travel', x: 3000, y: 2000, z: 5 })), 'forwarded', 'a different spot is a new order');
  assert.equal(r.toPeer().length, 2);
});

test('ScriptOrders: a follower / escort wanted by two players -> the first claim wins, the second is told', async () => {
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brannoc');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'escort', target: 'player', x: 10, y: 20, z: 0, duration: 0 })), 'forwarded');
  assert.equal(r.owned.get(REF.key), 'char-Avis');
  assert.equal(await r.orders.handle(b, o('ai', { package: 'follow', target: 'player', x: 0, y: 0, z: 0 })), 'follower_owned');
  assert.deepEqual(b.sent.filter((s) => s.name === 'ScriptOrderRefused').map((s) => [s.name, s.body.why]), [['ScriptOrderRefused', 'follower_owned']]);
  assert.equal(r.toPeer().length, 1);
  // Another actor is free.
  assert.equal(await r.orders.handle(b, o('ai', { package: 'follow', target: 'player', x: 0, y: 0, z: 0 }, REF2)), 'forwarded');
});

test('ScriptOrders: no order can name another player -- by is the sender, player bodies are not nameable', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  r.add(8, 'Brannoc');
  // A forged `by` in the args is not where by comes from; the forwarded by is the sender's id.
  assert.equal(await r.orders.handle(a, o('combat', { on: true, target: 'player', by: 8 })), 'forwarded');
  assert.equal(r.toPeer()[0]!.body.by, 7);
  assert.equal(await r.orders.handle(a, o('combat', { on: true, target: 'Generated:0x1a' })), 'target');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'follow', target: 'generated:0x2b', x: 0, y: 0, z: 0 })), 'target');
  // An NPC-on-NPC fight is a retail shape (skaal guards); the peer applies the story licence to it.
  assert.equal(await r.orders.handle(a, o('combat', { on: true, target: 'skaal_guard_a1' })), 'forwarded');
});

test('argSig: rounded numbers, sorted keys, case-folded strings', () => {
  assert.equal(argSig({ y: 2.4, x: 1.6, target: 'Player' }), 'target=player,x=2,y=2');
});

// ------------------------------------------------------------------ wired

const PEER_PASS = 'peer-secret';
const WREF = { __refnum: { index: 4242, contentFile: 0 } };

test('wired: a client ScriptEffect with order=true reaches the holder as ScriptOrder; without it nothing is forwarded', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, sharing: { scriptClasses: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, id: playerId };
  };
  const a = await join('Avis');
  // Today's shape (switch off, or a dialogue result): counted, never forwarded.
  a.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'combat', args: { on: true, target: 'player' }, script: 'x' });
  // An order.
  a.c.sendEvent('ScriptEffect', {
    ref: WREF, cellKey: '0,0', kind: 'combat', args: { on: true, target: 'player', order: true }, script: 'ambushscript',
  });
  const got = await peer.waitEvent('ScriptOrder');
  assert.deepEqual(got.value, {
    ref: WREF, cellKey: '0,0', kind: 'combat', args: { on: true, target: 'player' }, by: a.id, script: 'ambushscript',
  });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptOrder').length, 0, 'the unflagged effect was not forwarded (waitEvent took the order)');

  // An order-only kind, through the effect gate.
  a.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'stat', args: { op: 'set', stat: 'health', value: 0, order: true } });
  a.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'cast', args: { spell: 'fireball', target: 'player', order: true } });
  const cast = await peer.waitEvent('ScriptOrder', (v) => (v as { kind: string }).kind === 'cast');
  assert.equal((cast.value as { by: number }).by, a.id);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptOrder' && (e.value as { kind: string }).kind === 'stat').length, 0,
    'a lethal SetHealth is not an order (invalid at the gate)');

  // Escorts: the first character's claim wins (the recruit's arbitration, stored like one).
  const b = await join('Brannoc');
  a.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'ai',
    args: { package: 'escort', target: 'player', x: 10, y: 20, z: 0, duration: 0, order: true }, script: 'escortscript' });
  await peer.waitEvent('ScriptOrder', (v) => (v as { kind: string }).kind === 'ai');
  b.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'ai',
    args: { package: 'follow', target: 'player', x: 0, y: 0, z: 0, order: true }, script: 'escortscript' });
  const refused = await b.c.waitEvent('ScriptOrderRefused');
  assert.equal((refused.value as { why: string }).why, 'follower_owned');
  const doc = await server.world['cells'].get('0,0');
  assert.equal(doc.follows?.['c:4242:0']?.charId !== undefined, true, 'the scripted escort is stored like a recruit');
});

test('ScriptOrders: finding 2536: a second character\'s same walk out of the cell puts him there for them too; the same one\'s is a repeat', async () => {
  const moved: string[] = [], waits: string[] = [];
  const r = rig({ extra: {
    phaseRelevant: (_p, _c, refKey) => refKey === REF.key,
    relocateForOrder: (p, _ref, _cell, dest) => { moved.push(`${p.name} ${dest.cellKey}`); return true; },
    aiRepeated: (p) => { waits.push(p.name); },
  } });
  const a = r.add(7, 'Avis'), b = r.add(8, 'Bo'), out = (ref = REF): OrderInput => o('ai', { package: 'travel', x: 9000, y: 100, z: 0 }, ref);
  assert.equal(await r.orders.handle(a, out()), 'relocated');
  r.tick(90);
  assert.equal(await r.orders.handle(b, out()), 'relocated', 'not Avis\'s order said again');
  assert.deepEqual(moved, ['Avis 1,0', 'Bo 1,0']);
  r.tick(90);
  for (const p of [a, b]) assert.equal(await r.orders.handle(p, out()), 'duplicate', p.name);
  assert.deepEqual([moved.length, waits], [2, ['Avis', 'Bo']]);
  // One body for both: somebody no quest moves, and a walk inside the cell. One order goes out, as before.
  assert.equal(await r.orders.handle(a, out(REF2)), 'forwarded');
  assert.equal(await r.orders.handle(b, out(REF2)), 'idempotent');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 500, y: 600, z: 0 })), 'forwarded');
  assert.equal(await r.orders.handle(b, o('ai', { package: 'travel', x: 500, y: 600, z: 0 })), 'idempotent');
  assert.equal(r.toPeer().length, 2);
});

test('ScriptOrders: OT3-2504 a walk that finds the minute full is sent when there is room, unless something newer was said', async (t) => {
  const was = ScriptOrders.RETURN_SETTLE_MS;
  ScriptOrders.RETURN_SETTLE_MS = 5;
  const wait = (): Promise<void> => new Promise((ok) => setTimeout(ok, 40));
  const go = (x: number): OrderInput => o('ai', { package: 'travel', x, y: 100, z: 0 });
  /** Avis has used up her minute with this NPC and has just ordered the walk to 500. */
  const full = async (extra: Partial<ScriptOrderDeps> = {}) => {
    const r = rig({ extra });
    t.after(() => r.orders.close());
    const a = r.add(7, 'Avis'), b = r.add(8, 'Bo');
    for (let i = 1; i <= ScriptOrders.MAX_AI_PER_REF_PER_MIN; i++) assert.equal(await r.orders.handle(a, go(i)), 'forwarded');
    assert.equal(await r.orders.handle(a, go(500)), 'rate');
    const sent = () => r.toPeer().slice(ScriptOrders.MAX_AI_PER_REF_PER_MIN).map((e) => (e.body.args as Record<string, JsLike>).x ?? e.body.kind);
    return { r, a, b, sent };
  };
  t.after(() => { ScriptOrders.RETURN_SETTLE_MS = was; });

  const one = await full();
  await wait();
  assert.deepEqual(one.sent(), [], 'the minute is full: the limit holds');
  one.r.tick(61_000);
  await wait();
  assert.deepEqual(one.sent(), [500], 'said once, and he walks');
  await wait();
  assert.deepEqual(one.sent(), [500], 'once');

  const newer = await full();
  assert.equal(await newer.r.orders.handle(newer.a, go(501)), 'rate');
  newer.r.tick(61_000);
  await wait();
  assert.deepEqual(newer.sent(), [501], 'the last word counts');

  const friend = await full();
  assert.equal(await friend.r.orders.handle(friend.b, go(502)), 'forwarded');
  friend.r.tick(61_000);
  await wait();
  assert.deepEqual(friend.sent(), [502], 'a friend one step further has sent the same body on: it is not called back');

  const fight = await full();
  assert.equal(await fight.r.orders.handle(fight.a, o('combat', { on: true, target: 'player' })), 'forwarded');
  fight.r.tick(61_000);
  await wait();
  assert.deepEqual(fight.sent(), ['combat'], 'a walk given now would end the fight');

  // He strikes him himself, no script said so: the walk waits for the end of the fight, and not for ever.
  let fighting = true;
  const struck = await full({ inFight: () => fighting });
  struck.r.tick(61_000);
  await wait();
  assert.deepEqual(struck.sent(), [], 'a walk given now would end a fight nobody ordered');
  fighting = false;
  await wait();
  assert.deepEqual(struck.sent(), [500], 'the fight is over, and he walks');
  fighting = true;
  const long = await full({ inFight: () => fighting });
  long.r.tick(ScriptOrders.ORDER_DEFER_MAX_MS + 1000);
  await wait();
  fighting = false;
  await wait();
  assert.deepEqual(long.sent(), [], 'too long ago: the walk is given up, not sent into the fight');

  let copy: string | undefined; // the blow gave the player a copy of their own: the fight is on that one, the shared one stands in peace
  fighting = true;
  const forked = await full({ variantRoute: () => copy, inFight: (_p, _k, c) => fighting && c?.vphase === 'K' });
  copy = 'K';
  forked.r.tick(61_000);
  await wait();
  assert.deepEqual(forked.sent(), [], 'the walk would go to the copy that fights');
  fighting = false;
  await wait();
  assert.deepEqual(forked.sent(), [500]);

  const both = await full(); // the same body, two characters, the minute full for both
  for (let i = 1; i <= ScriptOrders.MAX_AI_PER_REF_PER_MIN; i++) assert.equal(await both.r.orders.handle(both.b, go(100 + i)), 'forwarded');
  assert.equal(await both.r.orders.handle(both.a, go(504)), 'rate');
  assert.equal(await both.r.orders.handle(both.b, go(503)), 'rate');
  both.r.tick(61_000);
  await wait();
  assert.deepEqual(both.sent().slice(ScriptOrders.MAX_AI_PER_REF_PER_MIN), [503], 'the newer word, and only that');

  const left = await full();
  left.r.players.delete(7);
  await wait();
  assert.equal((left.r.orders as unknown as { fullWalks: Map<string, unknown> }).fullWalks.size, 0, 'whoever has gone keeps no walk');

  const gone = await full();
  gone.r.orders.forgetActor(REF.key);
  gone.r.tick(61_000);
  await wait();
  assert.deepEqual(gone.sent(), [], 'his next life has nothing to do with it');

  let along = false; // "Come along", said in a talk: no order of a script
  const goes = await full({ walkGone: () => along });
  along = true;
  await wait();
  along = false; // and "wait here" a moment later
  goes.r.tick(61_000);
  await wait();
  assert.deepEqual(goes.sent(), [], 'whoever goes with them is not sent away from them');

  const parts = await full({ walkGone: () => true }); // he went with them when his script said it: this walk is the end of their way together
  await wait();
  parts.r.tick(61_000);
  await wait();
  assert.deepEqual(parts.sent(), [500], 'and goes where his script sends him');

  let held = true;
  const alone = await full({ holderOf: () => (held ? 1 : undefined) });
  held = false;
  alone.r.tick(61_000);
  await wait();
  held = true;
  await wait();
  assert.deepEqual(alone.sent(), [500], 'the simulator was away for a moment');
});

test('ScriptOrders: OT3-357 travel to another cell relocates a phase-listed NPC for the character; the shared one stays', async () => {
  const moved: { charId: string; dest: string }[] = [];
  const r = rig({ extra: {
    phaseRelevant: (_p, _c, refKey) => refKey === REF.key,
    relocateForOrder: (p, _ref, _cell, dest) => { moved.push({ charId: p.charId, dest: dest.cellKey }); return true; },
  } });
  const a = r.add(7, 'Avis');
  // 0,0 -> 1,0: another cell. Relocated, nothing reaches the shared original.
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 9000, y: 100, z: 0 })), 'relocated');
  assert.deepEqual(moved, [{ charId: 'char-Avis', dest: '1,0' }]);
  assert.equal(r.toPeer().length, 0);
  // Inside the cell: the shared order, as before (the NPC stays in everyone's reach).
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 500, y: 600, z: 0 })), 'forwarded');
  // Not phase-listed: as before, whatever the destination.
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 9000, y: 100, z: 0 }, REF2)), 'forwarded');
  // Finding 2461: a fact that could not be written (the stage tables refuse the claim) does not move the shared one instead.
  const over: string[] = [];
  const f = rig({ extra: { phaseRelevant: () => true, relocateForOrder: () => false, walkRefused: (p, ref, cellKey) => { over.push(`${p.name} ${ref.key} ${cellKey}`); } } });
  assert.equal(await f.orders.handle(f.add(8, 'Bo'), o('ai', { package: 'travel', x: 9000, y: 100, z: 0 })), 'relocate_refused');
  assert.equal(f.toPeer().length, 0, 'the one everybody shares stays');
  assert.deepEqual(over, [`Bo ${REF.key} 0,0`], 'and their script does not wait for good');
});

const walk = (x: number): OrderInput => o('ai', { package: 'travel', x, y: 100, z: 0 });
const later = (): Promise<void> => new Promise((ok) => setTimeout(ok, 120));
/** Avis has used up her minute with this NPC; Brannoc has not. `RATE_OVER_MS` is 60. */
async function spent(t: TestContext, extra: Partial<ScriptOrderDeps> = {}) {
  const was = ScriptOrders.RATE_OVER_MS;
  ScriptOrders.RATE_OVER_MS = 60;
  t.after(() => { ScriptOrders.RATE_OVER_MS = was; });
  const over: string[] = [], noted: string[] = [];
  const r = rig({ extra: { walkRefused: (p) => { over.push(p.name); }, walkUnsent: (p, x) => { noted.push(`${p.name} ${String(x.args['x'])}`); }, ...extra } });
  t.after(() => r.orders.close());
  const a = r.add(7, 'Avis'), b = r.add(8, 'Bo');
  for (let i = 1; i <= ScriptOrders.MAX_AI_PER_REF_PER_MIN; i++) assert.equal(await r.orders.handle(a, walk(i)), 'forwarded');
  return { r, a, b, over, noted };
}

test('ScriptOrders: finding 2461 a walk dropped for the rate limit: its script hears that it is over, later, and not once it has given another order', async (t) => {
  let along = false; // OT3-3637: one that is still kept is not over; this one is given up, they have asked him along
  const { r, a, over } = await keeps(t, { walkGone: () => along });
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  assert.deepEqual(over, [], 'not at once: a script that goes to and fro would never come under the limit again');
  along = true;
  await later();
  along = false;
  assert.deepEqual(over, ['Avis']);
  assert.equal(await r.orders.handle(a, walk(501)), 'rate');
  r.tick(61_000);
  assert.equal(await r.orders.handle(a, walk(502)), 'forwarded');
  await later();
  assert.deepEqual(over, ['Avis'], 'the walk that goes out is waited for, not the one before it');
});

/** As `spent`, with the kept walk looked at every 20 ms. */
async function keeps(t: TestContext, extra: Partial<ScriptOrderDeps> = {}) {
  const was = ScriptOrders.RETURN_SETTLE_MS;
  ScriptOrders.RETURN_SETTLE_MS = 20;
  t.after(() => { ScriptOrders.RETURN_SETTLE_MS = was; });
  const s = await spent(t, extra);
  return { ...s, sent: () => s.r.toPeer().slice(ScriptOrders.MAX_AI_PER_REF_PER_MIN).map((e) => (e.body.args as Record<string, JsLike>).x) };
}

test('ScriptOrders: OT3-3637 a walk that is still to go out is not over: its script does not say the next leg, which would take its place', async (t) => {
  const { r, a, over, sent } = await keeps(t);
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  await later();
  assert.deepEqual([sent(), over], [[], []], 'the minute is full, and he will be sent');
  r.tick(61_000);
  await later();
  assert.deepEqual([sent(), over], [[500], []], 'he walks the leg, and the arrival is the simulator\'s to say');
  assert.equal(await r.orders.handle(a, walk(501)), 'forwarded');
});

test('ScriptOrders: OT3-3637 a kept walk that is given up in the end is over then: a fight without an end, a companion', async (t) => {
  let fighting = true;
  const f = await keeps(t, { inFight: () => fighting });
  assert.equal(await f.r.orders.handle(f.a, walk(500)), 'rate');
  await later();
  assert.deepEqual(f.over, []);
  f.r.tick(ScriptOrders.ORDER_DEFER_MAX_MS + 1000);
  await later();
  assert.deepEqual([f.sent(), f.over], [[], ['Avis']]);
  let along = false;
  const g = await keeps(t, { walkGone: () => along });
  assert.equal(await g.r.orders.handle(g.a, walk(500)), 'rate');
  along = true;
  await later();
  assert.deepEqual([g.sent(), g.over], [[], ['Avis']]);
});

test('ScriptOrders: OT3-3637 the next walk waits in the line for a body of its own: the older kept one does not come after it; a friend\'s stays', async (t) => {
  let line = false;
  const { r, a, b, sent } = await keeps(t, { phaseRelevant: (p) => line && p.id === 7, walk: () => 'full', walkWaits: () => line });
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  line = true;
  assert.equal(await r.orders.handle(a, walk(501)), 'deferred');
  line = false; // it has its turn there, and is the line's to give
  r.tick(61_000);
  await later();
  assert.deepEqual(sent(), [], '501 is the last word');
  for (let i = 1; i <= ScriptOrders.MAX_AI_PER_REF_PER_MIN; i++) assert.equal(await r.orders.handle(b, walk(600 + i)), 'forwarded');
  assert.equal(await r.orders.handle(b, walk(700)), 'rate');
  line = true;
  assert.equal(await r.orders.handle(a, walk(502)), 'deferred');
  r.tick(61_000);
  await later();
  assert.equal(sent().at(-1), 700, 'one person\'s own body is no word about the one everybody shares');
});

test('ScriptOrders: OT3-3435 a friend\'s same walk goes out after all: the one whose order was dropped waits for it', async (t) => {
  const { r, a, b, over, noted } = await spent(t);
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  assert.equal(await r.orders.handle(b, walk(500)), 'forwarded', 'a friend at the same step: nobody has been sent yet');
  await later();
  assert.deepEqual([noted, over], [['Avis 500'], []], 'the NPC walks: it is not over');
  assert.equal(await r.orders.handle(a, walk(501)), 'rate');
  assert.equal(await r.orders.handle(b, walk(502)), 'forwarded');
  await later();
  assert.deepEqual([noted, over], [['Avis 500', 'Avis 501'], ['Avis']], 'another walk is not theirs');
});

test('ScriptOrders: OT3-3435 dropped for the limit of repeats while the NPC is on this very walk: they wait for it', async (t) => {
  const most = ScriptOrders.MAX_SAME_PER_CHAR_PER_MIN, again: string[] = [];
  t.after(() => { ScriptOrders.MAX_SAME_PER_CHAR_PER_MIN = most; });
  const { r, a, over } = await spent(t, { aiRepeated: (p, _ref, _v, _c, sig) => { again.push(`${p.name} ${sig}`); } });
  r.tick(11_000);
  ScriptOrders.MAX_SAME_PER_CHAR_PER_MIN = 0;
  const last = ScriptOrders.MAX_AI_PER_REF_PER_MIN;
  assert.equal(await r.orders.handle(a, walk(last)), 'rate');
  await later();
  assert.deepEqual([again, over], [[`Avis ${argSig(walk(last).args).replace('order=true,', '')}`], []]);
});

test('ScriptOrders: OT3-3435 the word is for the character: a new login does not lose it', async (t) => {
  const { r, a, over } = await spent(t);
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  r.players.delete(7);
  await later();
  assert.deepEqual(over, ['Avis']);
});

test('ScriptOrders: OT3-3435 a newer order that is kept for later ends the wait: no simulator holds the cell, or no body is free', async (t) => {
  let held = true, full = false;
  const kept: string[] = [];
  const { r, a, over } = await spent(t, { holderOf: () => (held ? 1 : undefined), unheard: (_p, x) => { kept.push(String(x.args['x'])); }, phaseRelevant: () => full, walk: () => 'full' });
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  held = false;
  assert.equal(await r.orders.handle(a, walk(501)), 'no_holder');
  await later();
  assert.deepEqual([kept, over], [['501'], []], 'it is told to the next simulator');
  held = true;
  assert.equal(await r.orders.handle(a, walk(502)), 'rate');
  full = true;
  assert.equal(await r.orders.handle(a, walk(503)), 'deferred');
  await later();
  assert.deepEqual(over, [], 'it waits in line');
});

test('ScriptOrders: OT3-3435 the newer order is dropped as well, for want of a copy: the script hears that it is over, after the ten seconds', async (t) => {
  let none = false;
  const { r, a, over, noted } = await spent(t, { comingCopy: () => (none ? null : undefined), phaseRefused: () => false });
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  none = true;
  assert.equal(await r.orders.handle(a, walk(501)), 'absent_in_phase');
  assert.equal(await r.orders.handle(a, walk(501)), 'absent_in_phase');
  assert.deepEqual([noted, over], [['Avis 500', 'Avis 501'], []], 'not at once: the limit has not been asked');
  await later();
  assert.deepEqual(over, ['Avis'], 'once');
});

test('ScriptOrders: OT3-3435 a walk that waits in the line for a free body, said again: only the line says when it is over', async (t) => {
  let line = false;
  const { r, a, over } = await spent(t, { comingCopy: () => (line ? null : undefined), phaseRelevant: () => line, walk: () => 'full', walkWaits: () => line });
  line = true;
  assert.equal(await r.orders.handle(a, walk(500)), 'deferred');
  assert.equal(await r.orders.handle(a, walk(500)), 'absent_in_phase');
  await later();
  assert.deepEqual(over, []);
});

test('ScriptOrders: OT3-3435 a newer order that is no walk, dropped by the same limit, still goes on the record', async (t) => {
  const kept: string[] = [];
  const { r, a, over } = await spent(t, { aiKept: (_p, x) => { kept.push(String(x.args['package'])); } });
  assert.equal(await r.orders.handle(a, walk(500)), 'rate');
  kept.length = 0;
  assert.equal(await r.orders.handle(a, o('ai', { package: 'wander', range: 0, duration: 0 })), 'rate');
  assert.deepEqual(kept, ['wander'], 'or a restart of the server gives the walk again');
  await later();
  assert.deepEqual(over, [], 'nobody waits for the walk any more');
});

test('ScriptOrders: OT3-3435 a walk out of the cell by somebody of whom no copy comes: its script hears that it is over', async (t) => {
  let none = false;
  const { r, a, over } = await spent(t, { comingCopy: () => (none ? null : undefined) });
  none = true;
  assert.equal(await r.orders.handle(a, walk(9000)), 'absent_in_phase');
  assert.deepEqual(over, []);
  await later();
  assert.deepEqual(over, ['Avis']);
});

test('ScriptOrders: OT3-3435 the copy comes within the ten seconds and the same walk goes out: it is not over', async (t) => {
  let none = false, copy: string | undefined;
  const { r, a, over } = await spent(t, { comingCopy: () => (none ? null : undefined), variantRoute: () => copy });
  r.tick(61_000);
  none = true;
  assert.equal(await r.orders.handle(a, walk(500)), 'absent_in_phase');
  copy = 'theirs';
  assert.equal(await r.orders.handle(a, walk(500)), 'forwarded');
  await later();
  assert.deepEqual(over, []);
});

test('ScriptOrders: OT3-357 travel / wander waits while another character talks to the NPC', async () => {
  const step = ScriptOrders.ORDER_DEFER_STEP_MS;
  ScriptOrders.ORDER_DEFER_STEP_MS = 5;
  try {
    let talking = true;
    const r = rig({ extra: { phaseRelevant: () => true, talkedToByOther: () => talking } });
    const a = r.add(7, 'Avis');
    assert.equal(await r.orders.handle(a, o('ai', { package: 'wander', range: 0, duration: 0 })), 'deferred');
    await new Promise((res) => setTimeout(res, 30));
    assert.equal(r.toPeer().length, 0, 'held while the other conversation lasts');
    talking = false;
    await new Promise((res) => setTimeout(res, 30));
    assert.equal(r.toPeer().length, 1, 'goes out when it ends');
    assert.equal((r.toPeer()[0]!.body.args as Record<string, JsLike>).package, 'wander');

    // The park cap: a conversation that never ends releases the order after ORDER_DEFER_MAX_MS.
    talking = true;
    const b = r.add(8, 'Bo');
    assert.equal(await r.orders.handle(b, o('ai', { package: 'wander', range: 300, duration: 5 }, REF2)), 'deferred');
    r.tick(ScriptOrders.ORDER_DEFER_MAX_MS + 1);
    await new Promise((res) => setTimeout(res, 30));
    assert.equal(r.toPeer().length, 2);
    r.orders.close();
  } finally { ScriptOrders.ORDER_DEFER_STEP_MS = step; }
});

test('ScriptOrders: finding 517: a stranger who ordered the same NPC after you and logged out does not take your waiting order along', async () => {
  const step = ScriptOrders.ORDER_DEFER_STEP_MS;
  ScriptOrders.ORDER_DEFER_STEP_MS = 5;
  try {
    let talking = true;
    const r = rig({ extra: { phaseRelevant: () => true, talkedToByOther: () => talking } });
    const a = r.add(7, 'Avis'), b = r.add(8, 'Bo');
    const travel = (x: number) => o('ai', { package: 'travel', x, y: 600, z: 0 });
    const xs = () => r.toPeer().map((e) => (e.body.args as Record<string, JsLike>).x);
    assert.equal(await r.orders.handle(a, travel(500)), 'deferred');
    assert.equal(await r.orders.handle(b, travel(700)), 'deferred');
    r.players.delete(b.id); // Bo logs out while a third player still talks to the NPC
    talking = false;
    await new Promise((res) => setTimeout(res, 30));
    assert.deepEqual(xs(), [500], 'the NPC walks where Avis\'s dialogue sent them');

    // Both still here: one body, so the newest order wins and goes out once.
    talking = true;
    r.players.set(b.id, b);
    r.tick(60_000);
    assert.equal(await r.orders.handle(a, travel(510)), 'deferred');
    assert.equal(await r.orders.handle(b, travel(710)), 'deferred');
    talking = false;
    await new Promise((res) => setTimeout(res, 30));
    assert.deepEqual(xs(), [500, 710]);

    // Out of reach for a moment while the conversation lasts: the order still waits.
    talking = true;
    r.tick(60_000);
    assert.equal(await r.orders.handle(a, travel(520)), 'deferred');
    (a as { cellKey?: string }).cellKey = '9,9';
    await new Promise((res) => setTimeout(res, 30));
    (a as { cellKey?: string }).cellKey = '0,0';
    talking = false;
    await new Promise((res) => setTimeout(res, 30));
    assert.deepEqual(xs(), [500, 710, 520]);
    r.orders.close();
  } finally { ScriptOrders.ORDER_DEFER_STEP_MS = step; }
});

// ------------------------------------------------------------------ OT3-902
// With scriptClasses on, each client runs its own DagothUrCreature2 on its puppet of the ONE shared
// Dagoth Ur (Fight 100: he fights in the shared world). A bystander whose HeartDestroyed is 0 ran
// the "keep alive" (SetHealth 1000) and its order reached the holder while A, whose Heart fell,
// fought him capped at 200: A's fight could not be won while B stood in the chamber.

test('storyConflictOf: a non-fighter whose story differs from a fighter\'s; a fighter, agreement or no fight is none', () => {
  const vals: Record<string, Record<string, number>> = { a: { heartdestroyed: 1 }, b: {}, c: { heartdestroyed: 1 } };
  const v = (c: string, g: string) => vals[c]?.[g] ?? 0;
  const G = new Set(['heartdestroyed']);
  const A = [{ charId: 'a', name: 'Avis' }];
  assert.deepEqual(storyConflictOf('b', G, A, v), { global: 'heartdestroyed', fighter: 'Avis' });
  assert.equal(storyConflictOf('a', G, A, v), undefined, 'the fighter\'s own copy');
  assert.equal(storyConflictOf('c', G, A, v), undefined, 'same story');
  assert.equal(storyConflictOf('b', G, [], v), undefined, 'nobody fights him');
  assert.equal(storyConflictOf('b', new Set(), A, v), undefined, 'the script reads no story global');
  assert.equal(storyConflictOf('b', undefined, A, v), undefined);
  assert.equal(storyConflictOf('b', G, [...A, { charId: 'b', name: 'Bo' }], v), undefined, 'a fighter himself');
});

test('ScriptOrders: OT3-902 a self order on the shared actor from a story that differs from its fighter\'s is dropped', async () => {
  const asked: string[] = [];
  const r = rig({ extra: { storyConflict: (p, _c, _r, script) => { asked.push(script); return p.name === 'Bo' ? { global: 'heartdestroyed', fighter: 'Avis' } : undefined; } } });
  const a = r.add(7, 'Avis');
  const b = r.add(8, 'Bo');
  const heal = (v: number) => o('stat', { op: 'set', stat: 'health', value: v }, REF, 'DagothUrCreature2');
  assert.equal(await r.orders.handle(b, heal(1000)), 'story_mismatch');
  assert.equal(await r.orders.handle(b, o('stat', { op: 'set', stat: 'magicka', value: 1000 }, REF, 'DagothUrCreature2')), 'story_mismatch');
  assert.equal(await r.orders.handle(b, o('spell', { spell: 'dagoth_ur_shield_01', added: true }, REF, 'DagothUrCreature2')), 'story_mismatch');
  assert.equal(r.toPeer().length, 0, 'nothing of the bystander\'s keep-alive reaches the holder');
  assert.equal(await r.orders.handle(a, heal(200)), 'forwarded', 'the fighter\'s cap does');
  assert.equal(r.toPeer().length, 1);
  // Not a self order (a cast at B, an AI package): not this rule's.
  assert.equal(await r.orders.handle(b, o('cast', { spell: 'fireball', target: 'player' }, REF, 'DagothUrCreature2')), 'forwarded');
  assert.ok(asked.every((s) => s === 'DagothUrCreature2'));
  // B's own copy of the actor (a fork / escort route) is B's to drive.
  const v = rig({ vphase: () => 'fk9', extra: { storyConflict: () => ({ global: 'heartdestroyed', fighter: 'Avis' }) } });
  assert.equal(await v.orders.handle(v.add(8, 'Bo'), heal(1000)), 'forwarded');
});

test('content table: OT3-902 scriptStoryGlobals name the story globals of each client-run script', async () => {
  const ct = await ContentTable.load(tmpDataDir());
  ct.setScriptClasses({
    dagothurcreature2: { run: 'client', attachedTo: ['dagoth_ur_2'], analysis: { globalsRead: ['HeartDestroyed', 'GhostFence'] } },
    fence: { run: 'world', attachedTo: ['fence_post'], analysis: { globalsWritten: ['GhostFence'] } },
    ambient: { run: 'client', analysis: {} },
  } as never);
  assert.deepEqual([...(ct.scriptStoryGlobals.get('dagothurcreature2') ?? [])], ['heartdestroyed']);
  assert.equal(ct.scriptStoryGlobals.get('ambient'), undefined);
  assert.equal(ct.scriptStoryGlobals.get('fence'), undefined);
});

/** OT3-902: a wired server with the class table ON and a one-script table (DagothUrCreature2 reads
 *  HeartDestroyed), the sim peer holding 0,0, and A (HeartDestroyed 1) and B (0) in it. */
async function dagothRig(t: import('node:test').TestContext, limits: Record<string, JsLike> = {}) {
  const dir = tmpDir('ot3-902-', t);
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    dagothurcreature2: { run: 'client', why: ['story-global'], attachedTo: ['dagoth_ur_2'], analysis: { globalsRead: ['HeartDestroyed'] } },
  }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, ...limits }, sharing: { scriptClasses: true } },
    });
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant');
  const epoch = (grant.value as { epoch?: number }).epoch ?? 0;
  const join2 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
    return c;
  };
  const a = await join2('Avis');
  const b = await join2('Brannoc');
  a.sendEvent('GlobalVarUpdate', { name: 'HeartDestroyed', value: 1 }); // A's Heart fell; B's did not
  await new Promise((r) => setTimeout(r, 300));
  const stat = (c: TestClient, stat: string, value: number) => c.sendEvent('ScriptEffect', {
    ref: WREF, cellKey: '0,0', kind: 'stat', args: { op: 'set', stat, value, order: true }, script: 'DagothUrCreature2' });
  const ordersBy = (c: TestClient) => peer.inbox.events.filter((e) => e.name === 'ScriptOrder' && (e.value as { by: number }).by === c.playerId);
  const mismatches = () => metrics.scriptOrders.get({ kind: 'stat', result: 'story_mismatch' }) ?? 0;
  /** B's keep-alive, then A's cap: the first stat order the holder gets must be A's 200, and none of B's. */
  const keepAliveDropped = async (what: string) => {
    const m0 = mismatches();
    stat(b, 'health', 1000);
    stat(b, 'magicka', 1000);
    await new Promise((r) => setTimeout(r, 200));
    stat(a, 'health', 200);
    const got = await peer.waitEvent('ScriptOrder', (v) => (v as { kind: string }).kind === 'stat');
    assert.equal((got.value as { by: number }).by, a.playerId, `${what}: the first stat order the holder gets is the fighter's cap`);
    assert.deepEqual((got.value as { args: unknown }).args, { op: 'set', stat: 'health', value: 200 });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(ordersBy(b).length, 0, `${what}: the bystander's SetHealth / SetMagicka 1000 never reached the holder`);
    assert.equal(mismatches() - m0, 2, `${what}: both of the bystander's orders were counted story_mismatch`);
  };
  return { server, peer, a, b, epoch, stat, ordersBy, keepAliveDropped };
}

test('wired: OT3-902 a bystander\'s DagothUrCreature2 keep-alive never reaches the shared Dagoth Ur while the Heart\'s destroyer fights him', async (t) => {
  const r = await dagothRig(t);
  r.peer.sendEvent('ActorFought', { ref: WREF, cellKey: '0,0', by: r.a.playerId! }); // A fights him
  await r.a.waitEvent('ForcedGreeting');
  await r.keepAliveDropped('A reported fighting him (ActorFought)');
});

// The harness's hitn: blow (s965) is a relayed CombatHit, not a peer-side swing: combat.ts actorHit
// makes its striker a fighter at once (quests.noteFought), before any ActorFought report.
test('wired: OT3-902 a relayed blow (the harness hitn: path) makes its striker the fighter whose story the shared actor follows', async (t) => {
  const r = await dagothRig(t, { harness: true });
  r.a.sendEvent('CombatHit', { target: { ref: WREF, cellKey: '0,0', epoch: r.epoch }, damage: { health: 50 }, strength: 1,
    sourceType: 'Melee', successful: true, hitPos: { x: 1, y: 2, z: 3 } });
  await r.peer.waitEvent('CombatHit');
  await r.keepAliveDropped('A struck him (relayed CombatHit)');
});

// Nobody has landed a blow yet: the human the actor fights (the holder's ActorAI combat) is the
// fighter. Here Dagoth Ur goes for A: B's keep-alive is still B's story, not the fight's.
test('wired: OT3-902 with no blow landed, the actor\'s combat target is the fighter', async (t) => {
  const r = await dagothRig(t);
  r.peer.sendEvent('ActorAI', { ref: WREF, cellKey: '0,0', epoch: r.epoch, combat: r.a.playerId! });
  await new Promise((res) => setTimeout(res, 200));
  await r.keepAliveDropped('he fights A (ActorAI combat), nobody struck');
  // And the other way round: he turns on B and nobody has struck -- B is then the fighter, and
  // A's cap is the order from a story that differs (dropped), B's own keep-alive is taken.
  r.peer.sendEvent('ActorAI', { ref: WREF, cellKey: '0,0', epoch: r.epoch, combat: r.b.playerId! });
  await new Promise((res) => setTimeout(res, 200));
  r.peer.inbox.events.length = 0;
  r.stat(r.a, 'health', 199);
  await new Promise((res) => setTimeout(res, 200));
  r.stat(r.b, 'health', 999);
  const got = await r.peer.waitEvent('ScriptOrder', (v) => (v as { kind: string }).kind === 'stat');
  assert.equal((got.value as { by: number }).by, r.b.playerId, 'with B the one he fights, the order taken is B\'s');
  await new Promise((res) => setTimeout(res, 150));
  assert.equal(r.ordersBy(r.a).length, 0, 'A, not fighting him, is not the fight\'s story');
});

test('GreetOwners: OT3-902 recentFighters is the shared actor\'s strikers within the window, cell names without case, forks apart', () => {
  const g = new GreetOwners();
  const ref = { kind: 'ref', index: 262014, contentFile: 1, key: 'c:262014:1' } as ObjRef;
  const other = { kind: 'ref', index: 262015, contentFile: 1, key: 'c:262015:1' } as ObjRef;
  const cell = "Akulakhan's Chamber";
  g.note(cell, ref, undefined, 'char-a', 1_000);
  g.note(cell, ref, undefined, 'char-b', 50_000);
  g.note(cell, ref, 'fk1', 'char-c', 60_000); // a fork's copy: not the shared actor's fight
  g.note(cell, other, undefined, 'char-d', 60_000);
  assert.deepEqual(g.recentFighters("akulakhan's chamber", ref.key, 90_000, 60_000).sort(), ['char-a', 'char-b']);
  assert.deepEqual(g.recentFighters(cell, ref.key, 90_000, 95_000), ['char-b'], "A's last blow is 94 s old: out of the window");
  assert.deepEqual(g.recentFighters(cell, ref.key, 90_000, 200_000), [], 'the fight lapsed');
  assert.deepEqual(g.recentFighters('-2,-9', ref.key, 90_000, 60_000), [], 'another cell');
});

// OT3-1063 finding 054: an NPC ordered to fight another NPC (HT_TheranaClothes 72's
// `Therana->StartCombat "Ra'Zahr"`) fights for the ordering character: the order is noted for each
// character that sent it, the idempotent repeat of a friend on the same step too; a fight on the
// player, a StopCombat and a refused order are not.
test('ScriptOrders: finding 054 an NPC-on-NPC StartCombat names its orderer (killeffects)', async () => {
  const noted: string[] = [];
  const r = rig({ extra: { orderedFight: (p, refKey, target) => { noted.push(`${p.name}|${refKey}|${target}`); } } });
  const a = r.add(7, 'Avis'), b = r.add(8, 'Bo');
  assert.equal(await r.orders.handle(a, o('combat', { on: true, target: "Ra'Zahr" })), 'forwarded');
  assert.equal(await r.orders.handle(b, o('combat', { on: true, target: "Ra'Zahr" })), 'idempotent', 'one fight on the shared actors');
  assert.deepEqual(noted, ["Avis|c:4242:0|ra'zahr", "Bo|c:4242:0|ra'zahr"]);
  await r.orders.handle(r.add(9, 'Cy'), o('combat', { on: true, target: 'player' }));
  await r.orders.handle(r.add(10, 'Di'), o('combat', { on: false, target: "ra'zahr" }));
  await r.orders.handle(r.add(11, 'Far', '20,20'), o('combat', { on: true, target: "ra'zahr" }));
  assert.equal(noted.length, 2, 'not a fight on the player, a StopCombat or an order out of reach');
});

test('ScriptOrders: OT3-1652 (finding 176) BecomeWerewolf on a peer NPC reaches the holder once per change; a respawn takes it again', async () => {
  assert.equal(orderArgsOk('werewolf', { on: true }), true);
  assert.equal(orderArgsOk('werewolf', { on: false }), true);
  assert.equal(orderArgsOk('werewolf', {}), false);
  assert.equal(orderArgsOk('werewolf', { on: 1 }), false);
  const r = rig();
  const a = r.add(7, 'Avis');
  const b = r.add(8, 'Brin');
  const ww = (on: boolean, ref = REF) => o('werewolf', { on }, ref, 'skaalwere1Script');
  assert.equal(await r.orders.handle(a, ww(true)), 'forwarded', 'the first client to see the siege werewolf');
  const sent = r.toPeer();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.body.kind, 'werewolf');
  assert.deepEqual(sent[0]!.body.args, { on: true });
  // wildwereScript calls BecomeWerewolf every frame, on every client that sees a hound.
  for (let i = 0; i < 30; i++) {
    r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
    assert.equal(await r.orders.handle(i % 2 ? a : b, ww(true)), 'idempotent');
  }
  assert.equal(r.toPeer().length, 1, 'one form change, not one per frame or per client');
  assert.equal(await r.orders.handle(a, ww(true, REF2)), 'forwarded', 'another hound');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(a, ww(false)), 'forwarded', 'UndoWerewolf is a change');
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, ww(true)), 'forwarded', 'and turning again is one');
  // The actor died and respawned a man: its script's next BecomeWerewolf turns it again.
  r.orders.forgetActor(REF.key);
  r.tick(ScriptOrders.ORDER_REPEAT_MS + 1);
  assert.equal(await r.orders.handle(b, ww(true)), 'forwarded');
  assert.equal(r.toPeer().length, 5);
});

test('ScriptOrders: OT3-1659 (finding 177) a freed slave\'s Drop on a peer NPC reaches the holder as a drop order', async () => {
  assert.equal(orderArgsOk('drop', { item: 'slave_bracer_left', count: 1 }), true);
  assert.equal(orderArgsOk('drop', { item: 'slave_bracer_left', count: 0 }), false);
  assert.equal(orderArgsOk('drop', { item: 'slave_bracer_left', count: 1.5 }), false);
  assert.equal(orderArgsOk('drop', { item: 'slave_bracer_left', count: 101 }), false);
  assert.equal(orderArgsOk('drop', { item: '', count: 1 }), false);
  assert.equal(orderArgsOk('drop', { count: 1 }), false);
  const r = rig();
  const a = r.add(7, 'Avis');
  const drop = (item: string) => o('drop', { item, count: 1 }, REF, 'slaveScript');
  assert.equal(await r.orders.handle(a, drop('slave_bracer_left')), 'forwarded');
  assert.equal(await r.orders.handle(a, drop('slave_bracer_right')), 'forwarded', 'the other bracer is another order');
  const sent = r.toPeer();
  assert.equal(sent.length, 2);
  assert.equal(sent[0]!.body.kind, 'drop');
  assert.deepEqual(sent[0]!.body.args, { item: 'slave_bracer_left', count: 1 });
  assert.deepEqual(sent[1]!.body.args, { item: 'slave_bracer_right', count: 1 });
});

test('ScriptOrders: OT3-1665 (finding 183) SadriFight arming Golena Sadri on a peer NPC reaches the holder as an arm order', async () => {
  assert.equal(orderArgsOk('arm', { item: 'ebony arrow_sadri', count: 50 }), true);
  assert.equal(orderArgsOk('arm', { item: 'ebony arrow_sadri', count: 0 }), false);
  assert.equal(orderArgsOk('arm', { item: 'ebony arrow_sadri', count: 101 }), false);
  assert.equal(orderArgsOk('arm', { item: 'ebony arrow_sadri', count: 2.5 }), false);
  assert.equal(orderArgsOk('arm', { count: 50 }), false);
  const r = rig();
  const a = r.add(7, 'Avis');
  const b = r.add(8, 'Brutus');
  const arm = () => o('arm', { item: 'ebony arrow_sadri', count: 50 }, REF, 'SadriFight');
  assert.equal(await r.orders.handle(a, arm()), 'forwarded');
  assert.equal(await r.orders.handle(a, arm()), 'duplicate', 'the same character\'s repeat is deduped');
  assert.equal(await r.orders.handle(b, arm()), 'idempotent', 'a friend\'s copy of the same top-up is one order');
  const sent = r.toPeer();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.body.kind, 'arm');
  assert.deepEqual(sent[0]!.body.args, { item: 'ebony arrow_sadri', count: 50 });
});

test('finding 2681: KarrodMovement turning the court to the duel reaches the holder, and is no walk of theirs', async () => {
  assert.equal(orderArgsOk('face', { x: 0, y: 0 }), true);
  assert.equal(orderArgsOk('face', { x: 0 }), false);
  assert.equal(orderArgsOk('face', { x: 0, y: 5_000_000 }), false);
  assert.ok(SCRIPT_EFFECT_KINDS.has('face'));
  const r = rig();
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, o('ai', { package: 'travel', x: 100, y: 580, z: -116 }, REF, 'KarrodMovement')), 'forwarded');
  assert.equal(await r.orders.handle(a, o('face', { x: 0, y: 0 }, REF, 'KarrodMovement')), 'forwarded');
  assert.deepEqual(r.toPeer().map((s) => s.body.kind), ['ai', 'face']);
  assert.deepEqual(r.toPeer()[1]!.body.args, { x: 0, y: 0 });
});

// Finding 188 (OT3-1063): Tribunal's karrodfightstopScript (on the King's guards) and helsethScript
// calm the throne room for the duellist (SetAlarm 0 / SetFight 0, gated on karrodFightStart, a story
// global). With scriptClasses on, the order reached the SHARED guard: a friend stealing in the room
// went unreported, Helseth kept Alarm 0 for the world, and an unfinished duel never restored it.
test('wired: finding 188 a duel\'s SetAlarm 0 / SetFight 0 on a shared guard is the duellist\'s view only; restore and logout end it', async (t) => {
  const dir = tmpDir('f188-', t);
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    karrodfightstopscript: { run: 'client', why: ['story-global'], attachedTo: ['royal guard_tienius'], analysis: { globalsRead: ['karrodFightStart', 'KarrodBeaten'] } },
  }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { scriptClasses: true } },
    });
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant');
  const epoch = (grant.value as { epoch?: number }).epoch ?? 0;
  const join2 = async (name: string) => {
    const c = await TestClient.connect(server.port);
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
    return c;
  };
  const a = await join2('Avis');
  t.after(() => a.close());
  const b = await join2('Brannoc');
  t.after(() => b.close());
  const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));
  const beat = (fight: number, alarm: number) => peer.sendEvent('ActorDisposition', { ref: WREF, cellKey: '0,0', epoch, ai: { fight, flee: 0, alarm } });
  const lastAi = (c: TestClient) => {
    const d = c.inbox.events.filter((e) => e.name === 'ActorDisposition' && (e.value as { ai?: unknown }).ai !== undefined);
    return (d[d.length - 1]?.value as { ai?: Record<string, number> } | undefined)?.ai;
  };
  const set = (c: TestClient, setting: string, value: number) => c.sendEvent('ScriptEffect', {
    ref: WREF, cellKey: '0,0', kind: 'aisetting', args: { op: 'set', setting, value, order: true }, script: 'karrodfightstopScript' });
  const orders = () => peer.inbox.events.filter((e) => e.name === 'ScriptOrder' && (e.value as { kind: string }).kind === 'aisetting');

  beat(40, 100); // the guard's record values, as the holder reports them
  await pause();
  assert.equal(lastAi(b)?.alarm, 100);
  // A's duel starts: the guard's script calms it on A's client.
  set(a, 'alarm', 0);
  set(a, 'fight', 0);
  await pause();
  assert.equal(orders().length, 0, 'the calming never reaches the shared guard on the holder');
  assert.deepEqual({ ...lastAi(a) }, { fight: 0 }, 'A is told: the guard is calm for A');
  assert.equal(lastAi(b)?.alarm, 100, 'B was told nothing new: the guard still reports B');
  // The holder's next beat: B sees the shared values, A keeps their calm guard.
  beat(40, 90);
  await pause();
  assert.deepEqual({ ...lastAi(b) }, { fight: 40, flee: 0, alarm: 90 }, 'B sees the shared guard');
  assert.deepEqual({ ...lastAi(a) }, { fight: 0, flee: 0, alarm: 0 }, 'A sees their duel\'s calm guard under the holder\'s beat');
  // The duel ends (KarrodBeaten): the script's own restore ends A's view, nothing reaches the shared guard.
  set(a, 'fight', 40);
  set(a, 'alarm', 90);
  await pause();
  assert.equal(orders().length, 0, 'a restore to the shared value is not a shared change');
  assert.deepEqual({ ...lastAi(a) }, { alarm: 90 });
  beat(40, 100);
  await pause();
  assert.equal(lastAi(a)?.alarm, 100, 'after the restore A follows the shared guard again');
  // An unfinished duel: A calms the guard and logs out; nothing of it outlives the session.
  set(a, 'alarm', 0);
  await pause();
  assert.equal(lastAi(a)?.alarm, 0);
  a.close();
  await pause(400);
  assert.equal(orders().length, 0);
  beat(30, 100);
  await pause();
  assert.equal(lastAi(b)?.alarm, 100);
  assert.equal((metrics.scriptOrders.get({ kind: 'aisetting', result: 'private' }) ?? 0) >= 5, true);
});

// Finding 189 (OT3-1675): vivecArenaScript sends SetFight 100 then StartCombat Player on Trebonius (a
// shared actor until the StartCombat forks him). The raise reached the SHARED actor, who then attacked
// every avatar. A Fight raise from a script that also sends StartCombat is now dropped (the fork
// carries the hostility); a raise from a script with no StartCombat (vampire clans) is forwarded as before.
test('wired: finding 189 a StartCombat script\'s SetFight raise on a shared actor is dropped; a raise with no StartCombat is forwarded', async (t) => {
  const dir = tmpDir('f189-', t);
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    vivecarenascript: { run: 'client', why: ['story-global'], attachedTo: ['common_ring_01_arena'], analysis: { globalsRead: ['ArenaFight'], refWrites: ['positioncell', 'setfight', 'startcombat'] } },
    vampire_aundae: { run: 'client', why: ['story-global'], attachedTo: ['aleri duro'], analysis: { globalsRead: ['VA_VampHunter'], refWrites: ['additem', 'addspell', 'setfight'] } },
  }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { scriptClasses: true } },
    });
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant');
  const epoch = (grant.value as { epoch?: number }).epoch ?? 0;
  const c = await TestClient.connect(server.port);
  c.playerId = (await c.joinAsNew('Avis')).playerId;
  t.after(() => c.close());
  await c.waitEvent('JournalSync');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
  const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));
  peer.sendEvent('ActorDisposition', { ref: WREF, cellKey: '0,0', epoch, ai: { fight: 30, flee: 0, alarm: 0 } });
  await pause();
  const orders = () => peer.inbox.events.filter((e) => e.name === 'ScriptOrder' && (e.value as { kind: string }).kind === 'aisetting');
  const raise = (script: string) => c.sendEvent('ScriptEffect', {
    ref: WREF, cellKey: '0,0', kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 100, order: true }, script });
  raise('vivecArenaScript');
  await pause();
  assert.equal(orders().length, 0, 'the arena\'s Fight 100 never reaches the shared actor');
  raise('Vampire_Aundae');
  await pause();
  assert.equal(orders().length, 1, 'a raise from a script with no StartCombat is the shared order, as before');
});

test('ScriptOrders: finding 188 an absolute Fight/Alarm order the privateAi hook keeps is never forwarded; a dialogue line is', async () => {
  const kept: string[] = [];
  const r = rig({ extra: { privateAi: (_p, _c, _r, setting, value, script) => { kept.push(`${script}:${setting}=${value}`); return true; } } });
  const a = r.add(7, 'Avis');
  assert.equal(await r.orders.handle(a, o('aisetting', { op: 'set', setting: 'alarm', value: 0 }, REF, 'karrodfightstopScript')), 'private');
  assert.equal(await r.orders.handle(a, o('aisetting', { op: 'mod', setting: 'fight', value: 10 }, REF, 'karrodfightstopScript')), 'forwarded');
  assert.equal(await r.orders.handle(a, o('aisetting', { op: 'set', setting: 'fight', value: 0 }, REF, '@dialogue:x')), 'forwarded');
  assert.deepEqual(kept, ['karrodfightstopScript:alarm=0']);
  assert.equal(r.toPeer().length, 2);
});

// Finding 625: girasScript's OnDeath runs `"Tidros Indaram"->SetFight 100` on his two brothers. One duellist's
// kill turned the shared brothers on everybody who walked into the room, for good (the peer's snapshot keeps it).
test('ScriptOrders: finding 625: a script that turns a peaceful quest NPC hostile turns the reporter\'s own copy, never the shared one', async () => {
  const raise = (value = 100, script = 'girasScript') => o('aisetting', { op: 'set', setting: 'fight', value }, REF, script);
  const copies = new Map<string, string>(), forks: string[] = [];
  let answer: 'forked' | 'refused' | 'not_forkable' = 'forked', fight: number | undefined = 30;
  const r = rig({
    fork: (p) => { forks.push(p.charId); if (answer === 'forked') copies.set(p.charId, `fk-${p.name}`); return answer; },
    extra: { variantRoute: (p) => copies.get(p.charId), sharedFight: () => fight },
  });
  const [a, b, c, d, e] = ['Avis', 'Bo', 'Cy', 'Dee', 'Eno'].map((n, i) => r.add(7 + i, n));
  assert.equal(await r.orders.handle(a!, raise()), 'forwarded');
  assert.equal(await r.orders.handle(b!, raise()), 'forwarded', 'the next duellist gets their own');
  assert.deepEqual(r.toPeer().map((s) => [s.body.by, s.body.vphase]), [[7, 'fk-Avis'], [8, 'fk-Bo']]);
  assert.equal(await r.orders.handle(a!, raise(90)), 'forwarded');
  assert.deepEqual(forks, ['char-Avis', 'char-Bo'], 'a copy they already have is not asked for again');
  answer = 'refused'; // he is dead in their world, say
  assert.equal(await r.orders.handle(c!, raise(95)), 'fork_refused');
  assert.equal(r.toPeer().length, 3, 'and the shared NPC is left alone');
  answer = 'not_forkable'; // no quest NPC: as before
  assert.equal(await r.orders.handle(d!, raise(96)), 'forwarded');
  forks.length = 0;
  assert.equal(await r.orders.handle(d!, raise(70)), 'forwarded', 'not hostile at 70');
  fight = 90; // hostile to everybody already (a vampire clan)
  assert.equal(await r.orders.handle(e!, raise(100, 'Vampire_Aundae')), 'forwarded');
  assert.deepEqual(forks, []);
});

test('ScriptOrders: finding 514: two characters at the same quest step order their OWN copies of an NPC within seconds; both copies are ordered', async () => {
  const mine: Record<string, string | undefined> = { 'char-Avis': 'fkA', 'char-Bo': 'fkB' };
  const r = rig({ extra: { variantRoute: (p) => mine[p.charId] } });
  const a = r.add(7, 'Avis'), b = r.add(8, 'Bo'), c = r.add(9, 'Cy'), d = r.add(10, 'Dee');
  const walk = () => o('ai', { package: 'travel', x: 4000, y: 4000, z: 0 }, REF, '@dialogue:nadene');
  assert.equal(await r.orders.handle(a, walk()), 'forwarded');
  r.tick(2_000);
  assert.equal(await r.orders.handle(b, walk()), 'forwarded', "b's copy is ordered too");
  assert.deepEqual(r.toPeer().map((s) => s.body.vphase), ['fkA', 'fkB']);
  // The shared original (nobody's copy) still takes the same order once, whoever sends it.
  assert.equal(await r.orders.handle(c, walk()), 'forwarded');
  assert.equal(await r.orders.handle(d, walk()), 'idempotent');
});

// Finding 672: the order meter kept a row per (character, actor, kind) for as long as the world ran.
// Runtime actors get a new id each, so on a world up for weeks the map never stopped growing.
test('ScriptOrders: the rate meter forgets what is over a minute old, and nothing newer', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const size = (): number => (r.orders as unknown as { rates: Map<string, number[]> }).rates.size;
  let most = 0;
  for (let i = 0; i < 40_000; i++) { // one order on a new actor every 1.5 s: seventeen hours
    r.tick(1_500);
    await r.orders.handle(a, o('combat', { on: true, target: 'player' }, { kind: 'net', netId: i, key: `n:${i}` } as unknown as ObjRef));
    most = Math.max(most, size());
  }
  assert.ok(most <= 4_200, `the meter reached ${most} rows`);
  // A meter still counting is never dropped, or the limit would lift: fill one actor's minute, crowd
  // the map with others past the point where it is swept, and the next order is still refused.
  const b = r.add(8, 'Bo');
  for (let i = 0; i < ScriptOrders.MAX_AI_PER_REF_PER_MIN; i++) {
    assert.equal(await r.orders.handle(b, o('ai', { package: 'travel', x: i * 10, y: 5, z: 0 })), 'forwarded');
  }
  for (let i = 0; i < 9_000; i++) {
    const c = r.add(100 + i, `C${i}`);
    await r.orders.handle(c, o('combat', { on: true, target: 'player' }, { kind: 'net', netId: 50_000 + i, key: `n:${50_000 + i}` } as unknown as ObjRef));
  }
  assert.equal(await r.orders.handle(b, o('ai', { package: 'travel', x: 990, y: 5, z: 0 })), 'rate');
});

// Finding 1361: lookoutScript as it runs (MS_Lookout): AiTravel to a place, on GetAiPackageDone an AiWander 0 a frame
// for three seconds, then the next AiTravel. The distances are the script's own, the pace that of an NPC walking.
test('finding 1361: Fargoth is sent on every one of his seven legs, also when three short ones follow each other', async () => {
  const r = rig(), a = r.add(7, 'Watcher');
  const legs = [[-11468, -71511, 173], [-11410, -72057, 133], [-11809, -72958, 36], [-11869, -71553, 141], [-12592, -71155, -43], [-11296, -70331, 246], [-11683, -67847, 298]];
  let [px, py] = [4701, 5881]; // his door
  for (const [lx, ly, z] of legs as [number, number, number][]) {
    const x = lx + 16384, y = ly + 73728; // laid into the rig's cell
    await r.orders.handle(a, o('ai', { package: 'travel', x, y, z }, REF, 'lookoutscript'));
    const last = r.toPeer().at(-1)!.body['args'] as { package: string; x?: number };
    assert.deepEqual([last.package, last.x], ['travel', x], `the leg to ${x},${y} reaches the peer`);
    r.tick(Math.hypot(x - px, y - py) / 145 * 1000);
    [px, py] = [x, y];
    for (let t = 0; t < 3000; t += 100) { await r.orders.handle(a, o('ai', { package: 'wander', range: 0, duration: 0 }, REF, 'lookoutscript')); r.tick(100); }
  }
  r.orders.close();
});

test('the orders of a minute are counted by kind and result, the kinds without a log line too, and once only', async () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  await r.orders.handle(a, o('combat', { on: true, target: 'player' }));
  await r.orders.handle(a, o('nonsense', {}));
  const t = r.orders.takeTally();
  assert.equal(t['combat.forwarded'], 1);
  assert.equal(Object.entries(t).filter(([k]) => k.startsWith('unknown.')).reduce((n, [, v]) => n + v, 0), 1);
  assert.deepEqual(r.orders.takeTally(), {});
});

test('ScriptOrders: finding 2270 the leader\'s story has him gone: a walk out of the cell is written down for the friend and is over, a stand leaves the walk, anything else ends it', async (t) => {
  const was = ScriptOrders.RATE_OVER_MS;
  ScriptOrders.RATE_OVER_MS = 60;
  t.after(() => { ScriptOrders.RATE_OVER_MS = was; });
  const did: string[] = [];
  let theirs = true, ended = 0, puts = true;
  let lined = false, at = '0,0';
  const r = rig({ extra: { phaseRefused: () => true, walkAway: (_p, _r, _c, later) => { if (theirs && later(at, 'his hut')) did.push('waits'); return theirs; }, walkLined: () => lined,
    escortOrderEnd: () => { ended++; return false; },
    walkDrop: () => { did.push('dropped'); }, relocateForOrder: (_p, _r, _c, dest, _s, home) => { did.push(`${home} ${dest.cellKey}`); return puts; }, walkUnwalked: () => { did.push('off the record'); }, walkRefused: () => { did.push('over'); } } });
  t.after(() => r.orders.close());
  const b = r.add(8, 'Bo');
  assert.equal(await r.orders.handle(b, walk(500)), 'deferred');
  lined = true;
  assert.equal(await r.orders.handle(b, walk(500)), 'duplicate', 'said in every frame it is one walk');
  lined = false; // their script has been told: the same walk is a new one
  assert.equal(await r.orders.handle(b, o('ai', { package: 'wander', range: 0, duration: 0 })), 'absent_in_phase');
  assert.deepEqual(did.splice(0), ['waits']);
  assert.equal(ended, 3, 'whatever is no following ends one that rests');
  assert.equal(await r.orders.handle(b, o('ai', { package: 'follow', target: 'player' })), 'absent_in_phase');
  assert.equal(ended, 3, 'a following does not');
  assert.deepEqual(did.splice(0), ['dropped']);
  assert.equal(await r.orders.handle(b, o('ai', { package: 'wander', range: 512, duration: 0 })), 'absent_in_phase');
  assert.deepEqual(did.splice(0), ['dropped']);
  assert.equal(await r.orders.handle(b, walk(9000)), 'absent_in_phase');
  await later();
  assert.deepEqual(did.splice(0), ['dropped', 'his hut 1,0', 'over']);
  puts = false;
  assert.equal(await r.orders.handle(b, walk(9200)), 'absent_in_phase');
  await later();
  assert.deepEqual(did.splice(0), ['dropped', 'his hut 1,0', 'over', 'off the record'], 'nothing was written: the login may put him right');
  assert.equal(await r.orders.handle(b, walk(900_000)), 'absent_in_phase');
  await later();
  assert.deepEqual(did.splice(0), ['dropped', 'over', 'off the record'], 'nobody is put so far away');
  at = '1,0'; // let go on the other side of the edge: from there it is a walk inside the cell
  assert.equal(await r.orders.handle(b, walk(9100)), 'deferred');
  assert.deepEqual(did.splice(0), ['waits']);
  theirs = false;
  assert.equal(await r.orders.handle(b, walk(500)), 'absent_in_phase');
  await later();
  assert.deepEqual(did, [], 'gone in their own story too');
  assert.equal(r.toPeer().length, 0);
});
