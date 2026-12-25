// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2330: a friend who has ended a quest is not moved on to another ending of it that the original never tells
// them: the giver has a line for whoever is done, and it stands above the other thanks. They were paid a second time, or
// read that they had failed. The scan says which endings go on (`chains`, finding 094).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- plain .mjs tool, no types
import { choicesAndChains, scan } from '../tools/scan-quests.mjs';

type Cond = { type: string; fn: string; cmp: string; name: string; value: number };
type Line = { id: string; result: string; conds: Cond[]; actor?: string; file?: number; index?: number; pcFaction?: string; pcRank?: number };
const jx = (cmp: number, value: number): Cond => ({ type: '4', fn: 'JX', cmp: String(cmp), name: 'hh_ebony', value }), dead: Cond = { type: '6', fn: 'DX', cmp: '3', name: 'the thief', value: 1 };
const DONE: Line = { id: 'done', result: '', actor: 'crassius', conds: [jx(3, 100)] }, MORE: Line = { id: 'more', result: 'Journal HH_Ebony 110\nModPCFacRep 10 "Hlaalu"', actor: 'crassius', conds: [jx(3, 50)] };
const chains = (...lines: Line[]): Record<string, number[]> | undefined => {
  const quests: Record<string, { branches: number[]; chains?: Record<string, number[]> }> = { hh_ebony: { branches: [100, 110] } };
  choicesAndChains({ dials: new Map([['ebony', { id: 'ebony', type: 0, infos: new Map(lines.map((l) => [l.id, { file: 0, ...l }])) }]]) }, quests, {});
  return quests['hh_ebony']!.chains;
};

test('finding 2330: an ending behind the line for whoever is done is not one they go on to', () => {
  assert.equal(chains(DONE, MORE), undefined, 'at 100 only "you have done this" is said');
  assert.deepEqual(chains(MORE, DONE), { 100: [110] }, 'said first, it is heard at 100');
  assert.deepEqual(chains({ ...DONE, conds: [jx(3, 110)] }, MORE), { 100: [110] }, 'a line for 110 says nothing at 100');
  assert.deepEqual(chains({ ...DONE, conds: [jx(3, 100), dead] }, MORE), { 100: [110] }, 'a line that asks for more than the journal is not for everybody');
  assert.deepEqual(chains({ ...DONE, actor: 'nileno' }, MORE), { 100: [110] }, 'somebody else says it');
  assert.deepEqual(chains({ ...DONE, pcRank: 5 }, MORE), { 100: [110] }, 'only to a high rank');
  assert.deepEqual(chains({ ...DONE, index: 70 }, MORE), { 100: [110] }, 'only to a friend');
  assert.equal(chains({ ...DONE, pcFaction: 'hlaalu' }, MORE), undefined, 'the quest is the House\'s own');
  assert.deepEqual(chains(DONE, { ...MORE, file: 1 }), { 100: [110] }, 'a line of a later file: where it stands is not known here');
});

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
test('finding 2330: the retail quests: no second thanks, and what goes on still goes on', { skip: mw ? false : 'no retail data (OMW_MWDATA)', timeout: 600_000 }, () => {
  const t = scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f))) as { quests: Record<string, { chains?: Record<string, number[]> }>; refEffects: object };
  const on = buildEffectTables(t.refEffects, t.quests as never).finishChains, goes = (q: string, a: number, b: number): boolean => on?.get(q)?.get(a)?.has(b) === true;
  const twice = 'hh_ebonydelivery hh_rentcollector hh_retaliation hh_bankfraud hh_indesp4 hr_findtharen hr_madmilk ht_slaverebellion il_maidentoken il_courtesy mt_db_darys tg_balmoradefenses fg_dissaplamine'.split(' ').filter((q) => goes(q, 100, 110));
  assert.deepEqual(twice, []);
  assert.deepEqual([goes('ic28_urjorad', 50, 55), goes('il_gnisisblight', 100, 200), goes('ms_hatandskirt', 50, 55)], [false, false, false]);
  assert.deepEqual([goes('bm_wolfgiver', 110, 120), goes('bm_frostgiant1', 90, 100), goes('ic1_marshmerrow', 5, 50), goes('town_ald_tiras', 3, 10), goes('fg_corprusstalker', 90, 100), goes('ic26_amanin', 50, 60), goes('hh_indesp2', 100, 110)], [true, true, true, true, true, true, true], 'the last: Nileno says "you have done this" only to somebody she likes (30)');
});
