// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1760 (OT3-1063): with script classes on, a script's line that says the same thing for as long as it holds does not
// use up what its actor, or its player, may be told in a minute.

import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptOrders, type ScriptOrderDeps } from '../src/core/scriptorders';
import type { Player } from '../src/core/players';
import type { JsLike } from '../src/proto/lser';

const player = (id: number, name: string, system = false) => {
  const sent: Record<string, JsLike>[] = [];
  return { p: { id, name, charId: `char-${name}`, cellKey: '0,0', system, peer: { sendEvent: (_n: string, b: Record<string, JsLike>) => { sent.push(b); } } } as unknown as Player, sent };
};
function rig() {
  const peer = player(1, 'simpeer', true), ann = player(7, 'Ann'), bea = player(8, 'Bea');
  let clock = 1_000_000;
  const deps: ScriptOrderDeps = { holderOf: () => 1, player: (id) => [peer, ann, bea].find((x) => x.p.id === id)?.p, phaseRefused: () => false, claimFollow: async () => 'ok', now: () => clock };
  const orders = new ScriptOrders(deps);
  const give = (who: Player, n: number, kind: string, args: Record<string, JsLike>, script = 'itermerelscript') =>
    orders.handle(who, { kind, cellKey: '0,0', ref: { kind: 'ref', index: n, contentFile: 0, key: `c:${n}:0` }, args: { ...args, order: true }, script });
  const heard = (n: number) => peer.sent.filter((b) => (b['ref'] as { __refnum: { index: number } }).__refnum.index === n).map((b) => (b['args'] as Record<string, JsLike>)['value']);
  return { orders, ann: ann.p, bea: bea.p, give, heard, tick: (ms: number) => { clock += ms; } };
}
const set = (setting: string, value: number) => ({ op: 'set', setting, value });
const REPEAT = 10_016; // the page says a standing line again on the first frame after ten seconds (objects.lua ORDER_REPEAT_S)

for (const friends of [false, true]) test(`finding 1760: a follower's walk of a minute and more, then SetHello 30, said once${friends ? ', two characters on the same walk' : ''}`, async (t) => {
  const r = rig();
  t.after(() => r.orders.close());
  const who = friends ? [r.ann, r.bea] : [r.ann];
  for (let s = 0; s < 9; s++) { for (const p of who) await r.give(p, 1, 'aisetting', set('hello', 0)); r.tick(REPEAT); }
  r.tick(-5_000); // the walk ends between two repeats
  assert.notEqual(await r.give(r.ann, 1, 'aisetting', set('hello', 30)), 'rate');
  assert.equal(r.heard(1).at(-1), 30, 'the actor was told to greet again');
});

for (const friends of [false, true]) test(`finding 1760: ten vampires told SetFight 100 for as long as the hunt lasts leave room for the player's other orders${friends ? ', with a friend whose page says the same' : ''}`, async (t) => {
  const r = rig();
  t.after(() => r.orders.close());
  const who = friends ? [r.ann, r.bea] : [r.ann];
  const dropped: string[] = [];
  for (let s = 0; s < 9; s++) {
    for (const p of who) for (let n = 1; n <= 10; n++) if (await r.give(p, n, 'aisetting', set('fight', 100), 'vampire_aundae') === 'rate') dropped.push(`${s}:${n}`);
    r.tick(REPEAT);
  }
  r.tick(-5_000);
  assert.equal(dropped.length, 0, dropped.slice(0, 5).join(', '));
  for (const p of who) assert.equal(await r.give(p, 99, 'combat', { on: true, target: 'player' }, 'questscript'), 'forwarded');
});

test('finding 1760: a page that floods is still held', async (t) => {
  const r = rig();
  t.after(() => r.orders.close());
  let went = 0;
  for (let i = 0; i < 40; i++) { if (await r.give(r.ann, 1, 'aisetting', set('hello', i)) === 'forwarded') went++; r.tick(100); }
  assert.equal(went, ScriptOrders.MAX_PER_REF_KIND_PER_MIN, 'new values on one actor');
  went = 0;
  for (let i = 0; i < 300; i++) if (await r.give(r.bea, 100 + i, 'aisetting', set('hello', 5)) === 'forwarded') went++;
  assert.equal(went, ScriptOrders.MAX_PER_CHAR_PER_MIN, 'new actors');
  // What sixty actors were last told, said again every ten seconds: an allowance of its own, and no more than that.
  went = 0;
  for (let s = 0; s < 5; s++) { r.tick(REPEAT); for (let i = 0; i < 60; i++) if (await r.give(r.bea, 100 + i, 'aisetting', set('hello', 5)) === 'forwarded') went++; }
  assert.equal(went, ScriptOrders.MAX_SAME_PER_CHAR_PER_MIN);
});
