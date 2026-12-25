// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-307: what a world script shows or plays on the sim peer (core/scriptfx.ts): a pose and an
// object sound reach the cell's viewers, a 2D sound and a MessageBox reach the causer only,
// only the holding peer may send them, and they are bounded and rate-limited per cell.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptFx, type ScriptFxDeps } from '../src/core/scriptfx';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';
import type { JsLike, LTable, LValue } from '../src/proto/lser';

interface Sent { name: string; body: Record<string, JsLike> }
function fakePlayer(id: number, name: string, system = false): Player & { sent: Sent[] } {
  const sent: Sent[] = [];
  return {
    id, name, charId: `char-${name}`, cellKey: 'balmora, outfitter', system, inWorld: true, sent,
    peer: { sendEvent: (n: string, b: Record<string, JsLike>) => { sent.push({ name: n, body: b }); } },
  } as unknown as Player & { sent: Sent[] };
}
const CELL = 'balmora, clagius clanler: outfitter';
const GATE = { __refnum: { index: 4242, contentFile: 0 } };
const L = (o: Record<string, unknown>): LTable => new Map(Object.entries(o) as [string, LValue][]);

function rig(opts: { holder?: number; absent?: Set<string> } = {}) {
  const peer = fakePlayer(1, 'simpeer', true);
  const players = new Map<number, Player & { sent: Sent[] }>([[1, peer]]);
  let clock = 1_000_000;
  let epoch = 3;
  const relayed: { cellKey: string; exceptId: number; name: string; body: Record<string, JsLike>; refKey: string }[] = [];
  const deps: ScriptFxDeps = {
    holderOf: () => opts.holder ?? 1,
    epochOf: () => epoch,
    roster: { get: (id: number) => players.get(id) },
    relay: (cellKey, exceptId, name, body, refKey) => {
      relayed.push({ cellKey, exceptId, name, body, refKey });
      for (const p of players.values()) if (p.id !== exceptId && !opts.absent?.has(`${p.charId}|${refKey}`)) p.peer.sendEvent(name, body);
    },
    present: (p, _c, refKey) => !opts.absent?.has(`${p.charId}|${refKey}`),
    now: () => clock,
  };
  const fx = new ScriptFx(deps);
  const add = (id: number, name: string) => { const p = fakePlayer(id, name); players.set(id, p); return p; };
  return { fx, peer, add, relayed, tick: (ms: number) => { clock += ms; }, setEpoch: (e: number) => { epoch = e; },
    restart: () => { players.set(1, fakePlayer(1, 'simpeer', true)); epoch++; } };
}
const pose = (rotX: number) => L({ ref: GATE, cellKey: CELL, x: 100, y: 200, z: 30, rotX, rotY: 0, rotZ: 1.5, script: 'bardoor' });
const count = (event: string, result: string) => metrics.scriptFx.get({ event, result }) ?? 0;

test('ScriptFx: the holder\'s pose reaches every viewer of the cell, all three angles', () => {
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brannoc');
  assert.equal(r.fx.handle(r.peer, 'ObjectPose', pose(1.92)), 'relayed');
  for (const p of [a, b]) {
    assert.deepEqual(p.sent, [{ name: 'ObjectPose', body: { ref: GATE, cellKey: CELL, x: 100, y: 200, z: 30, rotX: 1.92, rotY: 0, rotZ: 1.5 } }]);
  }
  assert.equal(r.peer.sent.length, 0, 'not back to the sender');
  assert.equal(r.relayed[0]!.refKey, 'c:4242:0');
});

test('ScriptFx: a later entrant is shown the pose the peer left, also after the room stood empty; a new sim peer forgets it', () => {
  const r = rig();
  r.fx.handle(r.peer, 'ObjectPose', pose(0.5));
  r.fx.handle(r.peer, 'ObjectPose', pose(1.92)); // the latest wins
  const c = r.add(9, 'Caius');
  c.sent.length = 0;
  r.fx.replay(c, CELL);
  assert.equal(c.sent.length, 1);
  assert.equal(c.sent[0]!.body.rotX, 1.92);
  r.fx.replay(r.peer, CELL);
  assert.equal(r.peer.sent.length, 0, 'never replayed to a peer');
  r.setEpoch(4); // finding 817: the room stood empty and is held again by the same peer, whose script remembers
  c.sent.length = 0;
  r.fx.replay(c, CELL);
  assert.equal(c.sent[0]?.body.rotX, 1.92);
  r.restart(); // a new sim peer: its script locals (Open) are back at their defaults
  c.sent.length = 0;
  r.fx.replay(c, CELL);
  assert.equal(c.sent.length, 0);
  assert.equal(r.fx.poses.has(CELL), false);
});

test('ScriptFx: a ref absent from the viewer\'s phase is not replayed', () => {
  const r = rig({ absent: new Set(['char-Avis|c:4242:0']) });
  r.fx.handle(r.peer, 'ObjectPose', pose(1));
  const a = r.add(7, 'Avis');
  r.fx.replay(a, CELL);
  assert.equal(a.sent.length, 0);
});

test('ScriptFx: only the holding peer sends; malformed bodies are refused and counted', () => {
  const r = rig({ holder: 2 });
  const a = r.add(7, 'Avis');
  const nh = count('ObjectPose', 'not_holder'), np = count('ObjectPose', 'not_peer'), inv = count('ObjectPose', 'invalid');
  assert.equal(r.fx.handle(r.peer, 'ObjectPose', pose(1)), 'not_holder');
  assert.equal(r.fx.handle(a, 'ObjectPose', pose(1)), 'not_peer');
  const ok = rig();
  assert.equal(ok.fx.handle(ok.peer, 'ObjectPose', L({ ref: GATE, cellKey: CELL, x: 1e9, y: 0, z: 0 })), 'invalid');
  assert.equal(ok.fx.handle(ok.peer, 'ObjectPose', L({ ref: GATE, cellKey: CELL, x: 1, y: 0, z: 0, rotX: 'a' })), 'invalid');
  assert.equal(ok.fx.handle(ok.peer, 'ObjectPose', L({ cellKey: CELL, x: 1, y: 0, z: 0 })), 'invalid');
  assert.equal(count('ObjectPose', 'not_holder') - nh, 1);
  assert.equal(count('ObjectPose', 'not_peer') - np, 1);
  assert.equal(count('ObjectPose', 'invalid') - inv, 3);
  assert.equal(a.sent.length, 0);
});

test('ScriptFx: per-cell rate limit (burst, then refill)', () => {
  const r = rig();
  r.add(7, 'Avis');
  let relayed = 0;
  for (let i = 0; i < ScriptFx.BURST + 10; i++) if (r.fx.handle(r.peer, 'ObjectPose', pose(i / 100)) === 'relayed') relayed++;
  assert.equal(relayed, ScriptFx.BURST);
  r.tick(1000);
  assert.equal(r.fx.handle(r.peer, 'ObjectPose', pose(2)), 'relayed');
});

test('ScriptFx: object sounds relay to the cell; a loop once per peer run until its stop, and replayed', () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const s = (mode: string, sound = 'lava layer', extra: Record<string, unknown> = {}) =>
    L({ ref: GATE, cellKey: CELL, mode, sound, volume: 9, pitch: 0, ...extra });
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', s('once', 'Door Creaky Open')), 'relayed');
  assert.deepEqual(a.sent[0], { name: 'ScriptSound', body: { ref: GATE, cellKey: CELL, mode: 'once', sound: 'Door Creaky Open', volume: 4, pitch: 0.1 } });
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', s('loop')), 'relayed');
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', s('loop')), 'duplicate');
  const c = r.add(9, 'Caius');
  r.fx.replay(c, CELL);
  assert.deepEqual(c.sent.map((x) => [x.name, x.body.mode]), [['ScriptSound', 'loop']]);
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', s('stop')), 'relayed');
  c.sent.length = 0;
  r.fx.replay(c, CELL);
  assert.equal(c.sent.length, 0, 'a stopped loop is not replayed');
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', s('bogus')), 'invalid');
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', s('once', 'x'.repeat(65))), 'invalid');
});

test('ScriptFx: a MessageBox and a 2D sound reach the causing player only', () => {
  const r = rig();
  const a = r.add(7, 'Avis'), b = r.add(8, 'Brannoc');
  assert.equal(r.fx.handle(r.peer, 'ScriptMessage', L({ text: 'This door is blocked.', by: 7, cellKey: CELL, script: 'blockeddoor' })), 'to_causer');
  assert.deepEqual(a.sent, [{ name: 'ScriptMessage', body: { text: 'This door is blocked.' } }]);
  assert.equal(b.sent.length, 0, 'a bystander sees nothing');
  assert.equal(r.fx.handle(r.peer, 'ScriptSound', L({ mode: '2d', sound: 'Dwemer Door Open', by: 8 })), 'to_causer');
  assert.deepEqual(b.sent, [{ name: 'ScriptSound', body: { mode: '2d', sound: 'Dwemer Door Open', volume: 1, pitch: 1 } }]);
  assert.equal(a.sent.length, 1);
  const un = count('ScriptMessage', 'unattributed');
  assert.equal(r.fx.handle(r.peer, 'ScriptMessage', L({ text: 'Random value is 12.00' })), 'unattributed');
  assert.equal(r.fx.handle(r.peer, 'ScriptMessage', L({ text: 'x', by: 1 })), 'unattributed', 'the peer is nobody\'s causer');
  assert.equal(r.fx.handle(r.peer, 'ScriptMessage', L({ text: 'x', by: 99 })), 'unattributed', 'a player who left');
  assert.equal(count('ScriptMessage', 'unattributed') - un, 3);
  assert.equal(r.fx.handle(a, 'ScriptMessage', L({ text: 'spoof', by: 8 })), 'not_peer');
  assert.equal(b.sent.length, 1);
  assert.equal(r.fx.handle(r.peer, 'ScriptMessage', L({ text: 'x'.repeat(513), by: 7 })), 'invalid');
});

test('ScriptFx: bounded per cell (the oldest pose is forgotten)', () => {
  const r = rig();
  for (let i = 0; i < ScriptFx.MAX_KEPT_PER_CELL + 5; i++) {
    r.tick(1000);
    r.fx.handle(r.peer, 'ObjectPose', L({ ref: { __refnum: { index: i + 1, contentFile: 0 } }, cellKey: CELL, x: 1, y: 2, z: 3 }));
  }
  assert.equal(r.fx.poses.get(CELL)!.size, ScriptFx.MAX_KEPT_PER_CELL);
  assert.equal(r.fx.poses.get(CELL)!.has('c:1:0'), false);
});

// OT3-1063 finding 731: how long the peer's script took for it goes with the pose, so the viewers' copy turns in that time.
test('ScriptFx: a pose says how long the turn took to those who saw it, not to a later entrant', () => {
  const r = rig();
  const a = r.add(7, 'Avis');
  const turned = (t: number) => L({ ref: GATE, cellKey: CELL, x: 100, y: 200, z: 30, rotX: 1, rotY: 0, rotZ: 1.5, t });
  r.fx.handle(r.peer, 'ObjectPose', turned(1.96));
  assert.equal(a.sent[0]!.body.t, 1.96);
  r.fx.handle(r.peer, 'ObjectPose', turned(900));
  assert.equal(a.sent[1]!.body.t, 3, 'bounded');
  const c = r.add(9, 'Caius');
  r.fx.replay(c, CELL);
  assert.equal('t' in c.sent[0]!.body, false, 'a room walked into shows the gate as it stands');
});
