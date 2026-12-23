// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1649: ONE ANSWER THAT WRITES TWO STAGES. "Follow me", said to Malexa, writes MV_CultistVictim 45 and at once 50. The
// scan took the two for two different answers: a friend was given the 45 and refused the 50. Nobody stands at 45 in the original,
// and nothing leads on from there: her husband's thanks ask for 50.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
// @ts-ignore -- plain .mjs tool, no types
import { choicesAndChains } from '../tools/scan-quests.mjs';

const answer = (value: number, result: string) => ({ id: `a${value}${result}`, result, conds: [{ type: '1', fn: '50', cmp: '0', name: '', value }] });
type Row = { choices?: number[][]; alternatives?: number[][] };
const choices = (...lines: { id: string; result: string; conds: object[] }[]): Row => {
  const quests: Record<string, Row> = { mv_c: {} };
  choicesAndChains({ dials: new Map([['ritual', { id: 'ritual', type: 0, infos: new Map([{ id: 'q', result: 'Choice "Follow me." 3 "Sorry." 4 "Later." 5', conds: [] }, ...lines].map((l) => [l.id, l])) }]]) }, quests, {});
  return quests['mv_c']!;
};

test('finding 1649: the stages of one answer are not two answers', () => {
  assert.deepEqual(choices(answer(3, 'Journal MV_C 45'), answer(4, 'Journal MV_C 46')), { choices: [[45, 46]] });
  assert.deepEqual(choices(answer(3, 'Journal MV_C 45\nJournal MV_C 50'), answer(4, 'Journal MV_C 46')),
    { choices: [[45, 46], [46, 50]], alternatives: [[46, 50]] }, '45 goes on to 50, and the no is not on the way');
  assert.deepEqual(choices(answer(3, 'Journal MV_C 45'), answer(4, 'Journal MV_C 46'), answer(5, 'Journal MV_C 50')), { choices: [[45, 46, 50]] }, 'three answers, as before');
  assert.deepEqual(choices(answer(3, 'Journal MV_C 45\nJournal MV_C 50'), answer(4, 'Journal MV_C 50')), {}, 'both lead to 50');
});

test('finding 1649: the retail quests: a friend goes with the whole answer, and never to another one', { skip: storySkip(), timeout: 600_000 }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const t = scan(defaultContentList(MW!)), tables = buildEffectTables(t.refEffects as never, t.quests as never);
  const play = (q: string, at: number, ...stages: number[]) => {
    const s = creditServer(['w', 'f'], tables);
    s.setJournal('w', q, at); s.setJournal('f', q, at);
    return stages.map((i) => s.write('w', q, i).f!.stage);
  };
  assert.deepEqual(play('mv_cultistvictim', 35, 45, 50, 100), [45, 50, 100], 'Malexa follows, and Sason thanks both');
  assert.deepEqual(play('mv_deadtaxman', 20, 30, 48, 50), [30, 48, 50], 'the tax money is handed over');
  // What was refused stays refused: the other answer, and the airship's ending.
  assert.equal(play('mv_cultistvictim', 45, 46)[0], 45, 'who has agreed is not moved to the no');
  assert.equal(play('mv_deadtaxman', 40, 45)[0], 40);
  assert.deepEqual(play('mv_cultistvictim', 40, 50, 100), [50, 100], 'asked by Sason first: the no is not on this way either');
  assert.equal(play('bm_airship', 60, 90, 100)[1], 90, 'Louis\'s reward is each one\'s own');
});
