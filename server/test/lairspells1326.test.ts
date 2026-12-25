// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1326 (OT3-1063): with script classes on, what a clan vampire's script gives it in one frame reaches the sim peer
// whole, for a full lair too, and does not use up what the player's other orders need.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ScriptOrders, type ScriptOrderDeps } from '../src/core/scriptorders';
import type { Player } from '../src/core/players';
import type { JsLike } from '../src/proto/lser';
import { MW, ROOT } from './esmfacts';

const player = (id: number, name: string, system = false) => {
  const sent: Record<string, JsLike>[] = [];
  return { p: { id, name, charId: `char-${name}`, cellKey: '0,0', system, peer: { sendEvent: (_n: string, b: Record<string, JsLike>) => { sent.push(b); } } } as unknown as Player, sent };
};
function rig() {
  const peer = player(1, 'simpeer', true), ann = player(7, 'Ann'), bea = player(8, 'Bea');
  let clock = 1_000_000;
  const deps: ScriptOrderDeps = { holderOf: () => 1, player: (id) => [peer, ann, bea].find((x) => x.p.id === id)?.p, phaseRefused: () => false, claimFollow: async () => 'ok', now: () => clock };
  const orders = new ScriptOrders(deps);
  const give = (who: Player, n: number, kind: string, args: Record<string, JsLike>, script = 'vampire_aundae') =>
    orders.handle(who, { kind, cellKey: '0,0', ref: { kind: 'ref', index: n, contentFile: 0, key: `c:${n}:0` }, args: { ...args, order: true }, script });
  return { orders, peer, ann: ann.p, bea: bea.p, give, tick: (ms: number) => { clock += ms; } };
}
const SPELLS = ['vampire blood aundae', 'vampire attributes', 'vampire skills', 'vampire immunities', 'vampire sun damage', 'vampire touch', 'vampire aundae specials'];

test('finding 1326: Ashmelech: ten vampires get all seven spells, their Restoration and their SetFight 90, with a friend beside', async (t) => {
  const r = rig();
  t.after(() => r.orders.close());
  const dropped: string[] = [];
  for (const who of [r.ann, r.bea]) {
    for (let n = 1; n <= 10; n++) {
      for (const spell of SPELLS) { const x = await r.give(who, n, 'spell', { spell, added: true }); if (x === 'rate') dropped.push(`${n} ${spell}`); }
      if (await r.give(who, n, 'stat', { op: 'mod', stat: 'restoration', value: 75 }) === 'rate') dropped.push(`${n} restoration`);
    }
    r.tick(16);
    for (let n = 1; n <= 10; n++) if (await r.give(who, n, 'aisetting', { op: 'set', setting: 'fight', value: 90 }) === 'rate') dropped.push(`${n} fight`);
    r.tick(3_000);
  }
  assert.equal(dropped.length, 0, `${dropped.length} dropped, the first: ${dropped.slice(0, 5).join(', ')}`);
  for (let n = 1; n <= 10; n++) {
    const got = r.peer.sent.filter((b) => (b['ref'] as { __refnum: { index: number } }).__refnum.index === n && b['kind'] === 'spell').map((b) => (b['args'] as Record<string, JsLike>)['spell']);
    assert.equal(got.join('|'), SPELLS.join('|'), `vampire ${n}: each once`);
  }
  assert.equal(await r.give(r.ann, 99, 'combat', { on: true, target: 'player' }, 'questscript'), 'forwarded', 'a quest order in the same minute');
});

test('finding 1326: a page that floods is still held: one spell on one actor six times a minute, 120 spell orders in all', async (t) => {
  const r = rig();
  t.after(() => r.orders.close());
  const one: string[] = [];
  for (let i = 0; i < 8; i++) { one.push(await r.give(r.ann, 1, 'spell', { spell: 'x', added: i % 2 === 0 })); r.tick(100); }
  assert.ok(one.filter((x) => x === 'forwarded').length <= ScriptOrders.MAX_PER_REF_KIND_PER_MIN);
  let went = 0;
  for (let i = 0; i < 300; i++) if (await r.give(r.ann, 2 + i, 'spell', { spell: `s${i}`, added: true }) === 'forwarded') went++;
  assert.ok(went <= ScriptOrders.MAX_SPELLS_PER_CHAR_PER_MIN, `${went}`);
  assert.equal(await r.give(r.ann, 99, 'resurrect', {}, 'questscript'), 'forwarded', 'and it costs a Resurrect nothing');
});

const skip = MW && existsSync(join(MW, 'Morrowind.esm')) ? false : 'no retail Data Files';
test('finding 1326: retail: no lair asks for more spells than a minute allows', { skip }, async () => {
  const { load } = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as { load(f: string[]): { scripts: Map<string, string> } };
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const db = load(defaultContentList(MW!));
  for (const id of ['vampire_aundae', 'vampire_berne', 'vampire_quarra']) {
    const spells = [...(db.scripts.get(id) ?? '').matchAll(/^\s*AddSpell/gim)].length;
    assert.equal(spells, 7, id);
    assert.ok(spells * 10 <= ScriptOrders.MAX_SPELLS_PER_CHAR_PER_MIN, 'ten in Ashmelech, ten in the two rooms of Galom Daeus');
  }
});
