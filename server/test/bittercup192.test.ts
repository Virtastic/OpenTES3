// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 192, OT3-1682): drinking from the Bittercup (+20 to the best attribute) was noted
// as stat_raise. The content table names the refs whose script raises a stat by an amount; after
// activating THAT ref, one raise of that size is explained. Anything else is noted as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { handleStateEvent, judgeHeldStatRaises, ABILITY_RAISE_MS, type StateCtx } from '../src/core/playerstate';
import { statRaises } from '../src/core/statraises';
import { ContentTable } from '../src/core/content-table';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';
// @ts-ignore -- a plain .mjs tool, no types
import { scriptStatRaises, statRaiseRefs } from '../tools/scan-quests.mjs';

const CUP = `begin bittercup
; the cup raises your top attribute by the var
if ( maxatt == 1 )
\tPlayer->ModStrength, 20
endif
if ( minatt == 1 )
\tPlayer->ModStrength, -20
endif
if ( maxatt == 8 )
\tPlayer->ModLuck 20
endif
Player->SetLongBlade 50
end`;
const CELL = 'Ald Daedroth, Inner Shrine';

function rig() {
  const doc: Record<string, unknown> = { stats: { level: 5, attributes: { strength: 60, luck: 30 }, skills: { longblade: 30 } }, spells: [] };
  const anomalies: string[] = [];
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} },
    spellType: () => undefined,
    peerFor: () => undefined,
    noteAnomaly: (_a: string, k: string) => anomalies.push(k),
  } as unknown as StateCtx;
  const player = { id: 7, name: 'b', accountKey: 'acct-192', charId: 'c192', cellKey: CELL, inWorld: true, peer: { sendEvent: () => {} } } as unknown as Player;
  return { ctx, player, anomalies };
}
const map = (o: Record<string, number>) => new Map(Object.entries(o));
const raises = () => metrics.implausibleGains.get({ kind: 'stat_raise' }) ?? 0;
const later = () => Date.now() + ABILITY_RAISE_MS + 1;

function wire(t: { after: (f: () => void) => void }) {
  const ct = ContentTable.defaults();
  ct.setStatRaiseRefs(statRaiseRefs(new Map([['0:9', { id: 'misc_bittercup', cell: CELL }], ['0:10', { id: 'misc_com_bucket_01', cell: CELL }]]),
    new Map([['bittercup', CUP]]), new Map([['bittercup', ['misc_bittercup']]]), new Set(['misc_bittercup', 'misc_com_bucket_01'])));
  const prev = statRaises.raisesOf;
  statRaises.raisesOf = (c, r) => ct.statRaisesOf(c, r);
  t.after(() => { statRaises.raisesOf = prev; });
}

test('scriptStatRaises: positive Mod lines, by stat, not Set or a lowering', () => {
  assert.deepEqual(scriptStatRaises(CUP), { 'attributes:strength': 20, 'attributes:luck': 20 });
  assert.deepEqual(scriptStatRaises('Player->ModMercantile, 3\n; Player->ModLuck, 50'), { 'skills:mercantile': 3 });
});

test('finding 192: drink from the Bittercup just activated: no stat_raise', (t) => {
  wire(t);
  const { ctx, player, anomalies } = rig();
  const before = raises();
  assert.equal(statRaises.noteActivated(player, CELL, '0:9'), true);
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 80, luck: 10 }) as never);
  judgeHeldStatRaises(ctx, player, true, later());
  assert.equal(raises(), before, 'an honest drink was noted as stat_raise');
  assert.deepEqual(anomalies, []);
});

test('finding 192: one activation explains one raise; a bucket, no activation, or a bigger step is noted', (t) => {
  wire(t);
  const { ctx, player, anomalies } = rig();
  const before = raises();
  assert.equal(statRaises.noteActivated(player, CELL, '0:10'), false, 'a bucket raises nothing');
  statRaises.noteActivated(player, CELL, '0:9');
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 80, luck: 30 }) as never); // explained, used up
  handleStateEvent(ctx, player, 'PlayerAttributes', map({ strength: 80, luck: 50 }) as never); // a second +20: not
  judgeHeldStatRaises(ctx, player, true, later());
  assert.equal(raises(), before + 1);
  const r2 = rig();
  statRaises.noteActivated(r2.player, CELL, '0:9');
  handleStateEvent(r2.ctx, r2.player, 'PlayerAttributes', map({ strength: 90, luck: 30 }) as never); // +30 > 20
  judgeHeldStatRaises(r2.ctx, r2.player, true, later());
  assert.equal(raises(), before + 2);
  assert.deepEqual([...anomalies, ...r2.anomalies], ['stat_raise', 'stat_raise']);
});

test('retail: the Bittercup is in the stat-raise table', { skip: !existsSync(process.env.OMW_MWDATA ? `${process.env.OMW_MWDATA}/Morrowind.esm` : '/nonexistent') }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs');
  const texts = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const rec of readRecords(`${process.env.OMW_MWDATA}/${f}`)) {
    if (rec.type === 'SCPT') texts.set((sub(rec, 'SCHD') as Buffer).toString('latin1', 0, 32).replace(/\0.*/s, '').toLowerCase(), zstr(sub(rec, 'SCTX')));
  }
  const cup = scriptStatRaises(texts.get('bittercup'));
  for (const a of ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck']) assert.equal(cup[`attributes:${a}`], 20, a);
  // Every retail script raising a stat past the 15-point signal is known (today only the Bittercup).
  const big = [...texts].filter(([, s]) => Object.values(scriptStatRaises(s) as Record<string, number>).some((n) => n > 15)).map(([id]) => id).sort();
  assert.deepEqual(big, ['bittercup']);
});
