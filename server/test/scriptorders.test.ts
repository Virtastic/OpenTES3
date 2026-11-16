// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-291: a client-class script's order on a peer-owned actor (AiFollow, StartCombat, Cast,
// SetFight, SetHealth ...) reaches the holder as ScriptOrder {kind, ref, cellKey, args, by},
// validated, deduped and rate-bounded; "player" is always the reporter.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import { ScriptOrders, orderArgsOk, argSig, type ScriptOrderDeps, type OrderInput } from '../src/core/scriptorders';
import type { Player } from '../src/core/players';
import type { ObjRef } from '../src/proto/ref';
import type { JsLike } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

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
  return { orders, peer, add, tick, toPeer, owned };
}
const o = (kind: string, args: Record<string, JsLike>, ref = REF, script = 'ambushscript'): OrderInput =>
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
  assert.equal(await r.orders.handle(far, o('cast', { spell: 'fireball', target: 'player' })), 'out_of_reach');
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

test('ScriptOrders: argument bounds -- no lethal SetHealth, casts at the player or self only, travel within two cells', async () => {
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'health', value: 0 }), false, 'SetHealth 0 is a kill, never an order');
  assert.equal(orderArgsOk('stat', { op: 'set', stat: 'health', value: 50 }), true);
  assert.equal(orderArgsOk('stat', { op: 'mod', stat: 'health', value: -20000 }), false);
  assert.equal(orderArgsOk('stat', { op: 'mod', stat: 'strength', value: 5 }), false);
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
  // A fact that could not be written falls back to the shared order.
  const f = rig({ extra: { phaseRelevant: () => true, relocateForOrder: () => false } });
  assert.equal(await f.orders.handle(f.add(8, 'Bo'), o('ai', { package: 'travel', x: 9000, y: 100, z: 0 })), 'forwarded');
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
