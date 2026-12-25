// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1601: THE BODY WAS GONE BEFORE THE FRIEND HAD SEARCHED IT. The healer's body has the amulet the wise woman
// asks for (MS_WhiteGuar). The leader takes it and tells her; that line writes 70 and takes the body away. A friend beside them is
// credited 70 and has no amulet: her last line (80) asks for it, and no body is left to search. Retail part skips without the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const GT = '2', LT = '4';
const asks = (name: string, cmp = GT, value = 0) => ({ type: '5', fn: 'iX', cmp, name, value });
const gone = (ref: string) => ({ op: 'disable', ref, args: [] });
const line = (index: number, conds: object[], effects: object[] = []) => ({ from: `info:x:${index}`, conds, parsed: { stagesSet: [{ quest: 'q', index }], effects } });
const CARRIES = new Map([['healer', [[1, 'Amulet'], [3, 'bread']]]]);
const found = (sources: object[]): unknown =>
  Object.fromEntries((sq.stageFound as (...a: unknown[]) => { index: string; items: string[] }[])(sources, { q: {} }, CARRIES).map((r) => [r.index, r.items]));

test('1601: what a stage takes away with its carrier, and a later line still asks for', () => {
  const last = line(80, [asks('amulet')]);
  assert.deepEqual(found([line(70, [asks('Amulet')], [gone('Healer')]), last]), { 70: ['amulet'] });
  assert.deepEqual(found([line(70, [asks('amulet')], [gone('healer')]), line(70, [asks('amulet')], [gone('healer')]), last]), { 70: ['amulet'] }, 'two lines that say the same');
  assert.deepEqual(found([line(70, [asks('amulet')], [gone('healer')])]), {}, 'nobody asks for it again');
  assert.deepEqual(found([line(70, [asks('amulet')], [gone('guar')]), last]), {}, 'the body stays: they can search it');
  assert.deepEqual(found([line(70, [asks('amulet')], [gone('healer')]), line(70, []), last]), {}, 'one line does not ask for it');
  assert.deepEqual(found([line(70, [asks('amulet')], [gone('healer'), { op: 'removeitem', ref: 'player', args: ['amulet', '1'] }]), last]), {}, 'it was handed in');
  assert.deepEqual(found([line(70, [asks('amulet')], [gone('healer')]), line(80, [asks('amulet', LT, 1)])]), {}, 'the later line wants them without it');
});

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm'));
test('1601: on the retail data a friend credited the wise woman\'s word has the amulet for her last line, once', { skip }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { defaultContentList } = await import('../tools/content-args.mjs') as { defaultContentList(d: string): string[] };
  const scanned = sq.scan(defaultContentList(MW!)) as { quests: Record<string, { found?: Record<string, string[]> }> };
  const AMULET = 'amulet of ashamanu (unique)';
  assert.deepEqual(Object.fromEntries(Object.entries(scanned.quests).filter(([, r]) => r.found).map(([q, r]) => [q, r.found])), { ms_whiteguar: { 70: [AMULET] } });
  const s = creditServer(['lead', 'friend', 'searched'], buildEffectTables(scanned as never, scanned.quests as never));
  for (const l of ['lead', 'friend', 'searched']) s.setJournal(l, 'ms_whiteguar', 65);
  s.docOf('searched')['inventory'] = [{ id: 'Amulet of Ashamanu (unique)', n: 1 }];
  const seen = s.write('lead', 'ms_whiteguar', 70);
  assert.equal(s.stageOf('friend', 'ms_whiteguar'), 70);
  assert.deepEqual(seen['friend']!.items, { [AMULET]: 1 });
  assert.deepEqual(seen['searched']!.items, {}, 'who has searched the body has it already');
});
