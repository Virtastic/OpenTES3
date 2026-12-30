// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2588: A FRIEND'S CUE WAS MINE TOO, AND I MISSED IT. Two friends have both taken the part of Tarvus (MS_Performers 10). Meryn
// sends one of them on the stage (30), and party credit gave 30 to the other: the script on the mark gives whoever has 30 fifteen seconds to
// stand on it, or writes 150, "you missed the cue", and there is no show any more. The row is written as the scanner writes it, so this
// runs without the retail files; the last test holds it to those.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { creditServer } from './creditserver';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';
import { ContentTable } from '../src/core/content-table';

const MW = process.env.OMW_MWDATA;
const retail = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? {} : { skip: 'no retail masters (OMW_MWDATA)' };
const Q = 'ms_performers';
const ROW = { stages: [10, 20, 30, 50, 100, 120, 150, 160], branches: [100, 120, 150, 160], pick: [120], choices: [[10, 100]], roads: { 50: [150] } };
type Lists = Record<'OWN_CUE_STAGES', Record<string, number[]> | undefined>;

const play = (tables: EffectTables): void => {
  const two = (w: number, f: number) => { const s = creditServer(['w', 'f'], tables); s.setJournal('w', Q, w); s.setJournal('f', Q, f); return s; };
  for (const at of [10, 20]) {
    const s = two(10, at);
    assert.equal(s.write('w', Q, 30).f!.stage, at, `the writer goes on the stage, the friend stays at ${at}`);
    assert.equal(s.write('w', Q, 50).f!.stage, at, 'the assassin of the writer\'s play is dead');
    assert.equal(s.write('w', Q, 120).f!.stage, at, 'and the writer is paid');
    for (const i of [30, 50, 120]) assert.equal(s.write('f', Q, i).f!.stage, i, `the friend's own play: ${i}`);
    assert.equal(s.stageOf('w', Q), 120);
    const off = two(30, at); // the writer misses the cue, and Meryn has done with them
    for (const i of [150, 160]) assert.equal(off.write('w', Q, i).f!.stage, at, `the writer's play is lost (${i}): the friend at ${at} still has theirs to come`);
  }
  const both = two(30, 30); // each on a cue of their own
  assert.equal(both.write('w', Q, 150).f!.stage, 30, 'the writer walks off: the friend plays on');
  assert.equal(two(30, 30).write('w', Q, 50).f!.stage, 50, 'the assassin fell beside both: shared as before');
};

test('finding 2588: who is sent on the stage goes alone', async () => {
  const { OWN_CUE_STAGES } = await import('../tools/scan-quests.mjs' as string) as Lists;
  play(buildEffectTables({ stages: {} } as never, { [Q]: { ...ROW, ...(OWN_CUE_STAGES?.[Q] ? { journey: OWN_CUE_STAGES[Q] } : {}) } } as never));
});

test('finding 2588 on the retail masters: the tables say so, and the assassin is alive for the friend whose turn is still to come', retail, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: never; quests: Record<string, typeof ROW & { journey?: number[] }>; storyKills: never; talk: never } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const t = scan(defaultContentList(MW!)), row = Object.entries(t.quests).find(([q]) => q.toLowerCase() === Q)![1];
  const { stages, branches, pick, choices, roads } = row;
  assert.deepEqual({ stages, branches, pick, choices, roads }, ROW, 'the row written by hand above');
  const tables = buildEffectTables(t.refEffects, t.quests as never);
  play(tables);
  const table = ContentTable.defaults();
  table.effectTables = tables; table.setStoryKills(t.storyKills); table.setStoryTalk(t.talk);
  for (const at of [10, 20]) assert.equal(table.storyGoesOnWith('dravil indrano', { [Q]: at }, [{ [Q]: 30 }]), true, `at ${at} Meryn sends nobody on the stage once Dravil is dead`);
});
