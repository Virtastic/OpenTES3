// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2981 (sp-with-friends 1870): A STRONG MAGE'S MAXIMUM. Magicka is the MODIFIED Intelligence times 1 plus the
// race's, the sign's and the gear's multipliers: 4.5 for a High Elf under the Atronach, 5 more in the Mantle of Woe.
// The server allowed five times the bare Intelligence, so the ring of an honest level-40 mage was a "base_step": an
// anomaly on the account at every putting on, and the maximum refused until the simulator's body said it as well.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { handleStateEvent, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';
import { jsToL } from '../src/proto/lser';
import { tmpDataDir } from './helpers';

type Raise = { int: number; mult: number; worn: boolean };
const RAISES: Record<string, Raise> = {
  'mantle of woe': { int: 0, mult: 5, worn: true },
  mp_ring_1: { int: 40, mult: 0, worn: true },
  scroll_of_wits: { int: 200, mult: 0, worn: false },
  p_fortify_intelligence_s: { int: 20, mult: 0, worn: false },
};
function mage(items: string[], mult = 4.5) {
  const doc = {
    stats: { level: 40, attributes: { intelligence: 100 }, skills: {}, dynamic: { hp: { c: 200, b: 200 }, mp: { c: 100, b: 100 * mult }, ft: { c: 300, b: 300 } } },
    spells: [], inventory: items.map((id) => ({ id, n: 1 })), equipment: {},
  };
  const anomalies: string[] = [];
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: typeof doc) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} }, peerFor: () => undefined, recordOf: () => undefined,
    magickaRaise: (id: string) => RAISES[id.toLowerCase()],
    noteAnomaly: (_a: string, k: string) => anomalies.push(k),
  } as unknown as StateCtx;
  const player = { id: 9, name: 'v', accountKey: `acct-1870-${items.join()}`, charId: 'c1870', cellKey: '0,0', inWorld: true, peerStatsAt: Date.now(),
    peer: { sendEvent: () => {} } } as unknown as Player;
  return {
    anomalies, player,
    claim: (b: number) => { handleStateEvent(ctx, player, 'PlayerStatsDynamic', jsToL({ mp: { c: 100, b } }) as never); return doc.stats.dynamic.mp.b; },
  };
}

test('a High Elf Atronach puts on a ring of Fortify Intelligence, and takes it off', () => {
  const m = mage(['mp_ring_1']);
  assert.equal(m.claim(630), 630, '(100 + 40) x 4.5');
  assert.equal(m.claim(450), 450);
  assert.deepEqual(m.anomalies, []);
});

test('the Mantle of Woe: five times the Intelligence on top, with a ring as well', () => {
  const m = mage(['Mantle of Woe', 'mp_ring_1']);
  assert.equal(m.claim(950), 950, '100 x 9.5');
  assert.equal(m.claim(1330), 1330, '140 x 9.5');
  assert.deepEqual(m.anomalies, []);
});

test('a running potion of the game counts; one still in the pack, or a scroll, does not', () => {
  const m = mage(['p_fortify_intelligence_s', 'scroll_of_wits']);
  assert.equal(m.claim(540), 450);
  assert.deepEqual(m.anomalies, ['base_step']);
  m.player.actives = new Map([['1', { key: '1', id: 'p_fortify_intelligence_s', effects: [0] }]]);
  assert.equal(m.claim(540), 540, '(100 + 20) x 4.5');
});

test('nothing on, or more than the gear can give, is refused as before', () => {
  assert.equal(mage([]).claim(630), 450);
  const m = mage(['mp_ring_1']);
  assert.equal(m.claim(2000), 450);
  assert.deepEqual(m.anomalies, ['base_step']);
});

const MW = process.env['OMW_MWDATA'];
test('on the retail files: the Mantle, the Robe and the potions', { skip: MW === undefined || !existsSync(join(MW, 'Morrowind.esm')) }, () => {
  const out = join(tmpDataDir(), 'content-table.json');
  execFileSync(process.execPath, [join(import.meta.dirname, '..', 'tools', 'gen-content-table.mjs'), '--out', out,
    ...['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW!, f))], { stdio: 'ignore' });
  const r = (JSON.parse(readFileSync(out, 'utf8')) as { magickaRaises: Record<string, [number, number, number]> }).magickaRaises;
  assert.deepEqual(r['mantle of woe'], [0, 5, 1]);
  assert.deepEqual(r["exquisite_robe_drake's pride"], [10, 0, 1]);
  assert.equal(r['p_fortify_intelligence_s']?.[2], 0);
  assert.ok(r['p_fortify_intelligence_s']![0] > 0);
});
