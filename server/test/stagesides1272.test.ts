// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1272: TWO SIDES OF RAVEN ROCK. One friend sided with Falco (ColonySide 1), the other with Carnius (2),
// and they play the colony beside each other. Both sides share the quests CO_4, CO_5, CO_7, CO_10 and CO_11, and party credit
// handed Carnius's stages to Falco's friend: at CO_10 110 Falco, who asks for exactly 100, has no more work for them.
// The retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

type Cond = { type: string; fn: string; cmp: string; name?: string; value: number };
const side = (value: number): Cond => ({ type: '2', fn: 'sX', cmp: '0', name: 'Side', value });
const answer = (value: number): Cond => ({ type: '1', fn: '50', cmp: '0', value });
const line = (index: number, conds: Cond[], dial?: object) => ({ from: `info:x:${index}`, parsed: { stagesSet: [{ quest: 'q', index }] }, conds, actor: 'falco', dial });
const choice = { branches: [40, 50], globals: { 40: { set: { side: 1 } }, 50: { set: { side: 2 } } } };
const sides = (sources: object[], pick: object = choice): unknown =>
  Object.fromEntries((sq.stageSides as (...a: unknown[]) => { index: string; side: object }[])(sources, { pick, q: {} }).map((r) => [r.index, r.side]));

test('1272: a stage belongs to a side when every line that writes it asks for that side', () => {
  assert.deepEqual(sides([line(100, [side(1)]), line(110, [side(2)])]), { 100: { side: [1] }, 110: { side: [2] } });
  assert.deepEqual(sides([line(60, [side(1)]), line(60, [side(2)])]), {}, 'both sides reach it');
  assert.deepEqual(sides([line(60, [side(1)]), line(60, [])]), {}, 'a line anybody can hear');
  assert.deepEqual(sides([line(100, [side(1)])], { branches: [40], globals: { 40: { set: { side: 1 } } } }), {}, 'nobody can choose otherwise');
  const question = { actor: 'falco', conds: [side(1)], result: 'Choice "The smith." 1 "The trader." 2' };
  assert.deepEqual(sides([line(30, [answer(1)], { infos: new Map([['a', question]]) })]), { 30: { side: [1] } }, 'the question asks for it');
  assert.deepEqual(sides([line(30, [answer(3)], { infos: new Map([['a', question]]) })]), {}, 'an answer to no question here');
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm'));
test('1272: on the retail data a friend on Falco\'s side is not moved along Carnius\'s, nor the other way', { skip }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { globals?: Record<string, { side?: Record<string, number[]> }> }> };
  const names = new Set<string>(), of: Record<string, number[] | undefined> = {};
  for (const [q, r] of Object.entries(scanned.quests)) for (const [i, g] of Object.entries(r.globals ?? {})) for (const [n, v] of Object.entries(g.side ?? {})) { names.add(n); of[`${q}:${i}`] = v; }
  assert.deepEqual([...names], ['colonyside'], 'the only side of the retail game');
  // The five quests both sides play, read against the lines on 2026-12-22; CO_4 60/70 and 100/110 are open to both.
  for (const [k, v] of Object.entries({ 'co_4:30': [1], 'co_4:40': [1], 'co_4:50': [1], 'co_4:60': undefined, 'co_4:100': undefined, 'co_5:65': [2], 'co_5:70': [2], 'co_5:80': [1],
    'co_7:80': [1], 'co_7:90': [1], 'co_7:100': [2], 'co_7:110': [2], 'co_10:90': undefined, 'co_10:100': [1], 'co_10:110': [2], 'co_11:10': [2], 'co_11:20': [1] })) assert.deepEqual(of[k], v, k);

  const s = creditServer(['lead', 'other', 'same'], buildEffectTables(scanned as never, scanned.quests as never));
  const at = (writer: number, q: string, from: number, to: number): [number | undefined, number | undefined] => {
    for (const l of ['lead', 'other', 'same']) {
      s.setJournal(l, q, from);
      (s.docOf(l)['globals'] ??= {} as Record<string, number>);
      (s.docOf(l)['globals'] as Record<string, number>)['colonyside'] = l === 'other' ? 3 - writer : writer;
    }
    s.write('lead', q, to);
    return [s.stageOf('other', q), s.stageOf('same', q)];
  };
  assert.deepEqual(at(2, 'co_10', 90, 110), [90, 110], 'Falco asks for CO_10 at exactly 100');
  assert.deepEqual(at(1, 'co_10', 90, 100), [90, 100], 'Carnius asks for 90, then for 110');
  assert.deepEqual(at(1, 'co_4', 20, 30), [20, 30], 'Carnius asks who shall come at exactly 20');
  assert.deepEqual(at(2, 'co_5', 60, 65), [60, 65], 'Falco pays at exactly 60');
  // Finding 1854: the end of the last quest both sides play, which 1272 named and still handed across.
  assert.deepEqual([of['co_11:60'], of['co_11:70']], [[1], [2]], 'the guards are reported to one\'s own man');
  assert.deepEqual(at(2, 'co_11', 30, 70), [30, 70], 'Falco has not heard of the guards yet');
  assert.deepEqual(at(1, 'co_11', 30, 60), [30, 60], 'nor has Carnius');
});

test('1854: an answer no menu of its topic offers is a line nobody hears', () => {
  const heard = sq.answerOffered as (d: object, l: object) => boolean;
  const dial = { infos: new Map([['a', { result: 'Choice: "Three." 3 "Nevermind." 2' }], ['b', { result: '; Choice "Old." 9' }]]) };
  assert.deepEqual([2, 3, 9].map((n) => heard(dial, { conds: [answer(n)] })), [true, true, false]);
  assert.equal(heard(dial, { conds: [side(1)] }), true, 'a line that waits for no answer');
});
