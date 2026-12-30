// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2586: MORE ANSWERS THAT WERE A FRIEND'S TOO. The locket handed to Bolvyn Venim, the ledger to Yngling, the
// agent told where Addhiranirr is, and four refusals after which nobody asks again: party credit gave them to the friend beside
// the one who answered. The lists of findings 1851 and 2300 missed them. The rows below are written as the scanner writes
// them, so this runs without the retail files; the last test holds the rows to those.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { creditServer } from './creditserver';
import { buildEffectTables, type EffectTables } from '../src/phase/effectcheck';

const MW = process.env.OMW_MWDATA;
const retail = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? {} : { skip: 'no retail masters (OMW_MWDATA)' };

type Row = { stages: number[]; branches: number[]; choices: number[][]; roads?: Record<string, number[]>; slips?: number[] };
const ROWS: Record<string, Row> = {
  tg_ss_generosity1: { stages: [1, 10, 30, 50, 55, 100, 110], branches: [100, 110], choices: [[30, 50, 55]] },
  tg_ss_yngling: { stages: [10, 50, 100, 110], branches: [100, 110], choices: [[50, 100]] },
  a1_6_addhiranirrinformant: { stages: [5, 10, 12, 15, 30, 45, 53, 56, 60], branches: [45, 60], choices: [[15, 53], [56, 60]] },
  mv_runawayslave: { stages: [10, 20, 30, 35, 36, 90, 97, 100, 103, 105, 120, 130, 140], branches: [100, 105, 120, 130, 140], choices: [[30, 35, 36]], roads: { 97: [103] } },
  mv_monsterdisease: { stages: [10, 20, 30, 40, 46, 47, 48, 49, 50, 60, 70], branches: [60, 70], choices: [[40, 46, 48]] },
  ms_adulterer: { stages: [10, 20, 30, 100, 110, 120, 130, 150, 160, 170, 180], branches: [150, 160, 170, 180], choices: [[10, 100]], roads: { 100: [150], 120: [150, 170], 130: [150, 170] } },
  ms_barbarianbook: { stages: [10, 20, 30, 40, 100, 110, 140, 150, 160, 200], branches: [110, 140, 150, 160, 200], choices: [[20, 100], [40, 110]] },
};
const SLIPS: Record<string, number[]> = { tg_ss_generosity1: [30], tg_ss_yngling: [50], a1_6_addhiranirrinformant: [53, 56],
  mv_runawayslave: [36], mv_monsterdisease: [48], ms_adulterer: [100, 110], ms_barbarianbook: [100] };

type Case = [quest: string, friendAt: number, writerFrom: number | undefined, answer: number, friendsRoad: number[], writerEndsAt: number, what: string];
const CASES: Case[] = [
  ['tg_ss_generosity1', 10, 10, 30, [50, 100], 30, 'the locket is handed to Bolvyn Venim'],
  ['tg_ss_generosity1', 1, 10, 30, [10, 55, 100], 30, 'the same, and the friend has only heard of the locket'],
  ['tg_ss_yngling', 10, 10, 50, [100], 50, 'the ledger is torn up'],
  ['a1_6_addhiranirrinformant', 12, 12, 53, [15, 30, 45], 53, 'the agent is told'],
  ['a1_6_addhiranirrinformant', 30, 12, 53, [45], 53, 'the friend has already sent the agent away'],
  ['a1_6_addhiranirrinformant', 45, 12, 53, [], 53, 'the friend has only to go back to Caius, who asks for 45'],
  ['mv_runawayslave', 20, 20, 36, [30], 36, 'Reeh-Jah is left to himself'],
  ['mv_monsterdisease', 30, 30, 48, [40], 48, 'Din is threatened'],
  ['ms_adulterer', 30, undefined, 100, [150], 100, 'who hears of it for the first time has no time; the friend has the report to give'],
  ['ms_barbarianbook', 10, 10, 100, [20], 100, 'Thrud is told no'],
];
const play = (tables: EffectTables): void => {
  for (const [q, at, from, answer, road, end, what] of CASES) {
    const s = creditServer(['w', 'f'], tables);
    if (from !== undefined) s.setJournal('w', q, from);
    s.setJournal('f', q, at);
    assert.equal(s.write('w', q, answer).f!.stage, at, `${q}: ${what}; the friend stays at ${at}`);
    let writer = answer;
    for (const i of road) {
      const got = s.write('f', q, i);
      assert.equal(got.f!.stage, i, `${q} ${i}: the friend goes on`);
      writer = got.w!.stage!;
    }
    assert.equal(writer, end, `${q}: the answer of the writer stands`);
  }
};

test('finding 2586: the answer of one friend is not the other one\'s', async () => {
  const { SLIP_STAGES, REFUSED_STAGES } = await import('../tools/scan-quests.mjs' as string) as Record<'SLIP_STAGES' | 'REFUSED_STAGES', Record<string, number[]>>;
  const quests = Object.fromEntries(Object.entries(ROWS).map(([q, row]) => [q, { ...row, slips: [...(REFUSED_STAGES[q] ?? []), ...(SLIP_STAGES[q] ?? [])] }]));
  play(buildEffectTables({ stages: {} } as never, quests as never));
});

test('finding 2586 on the retail masters: with the tables of the real files', retail, async () => {
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refEffects: unknown; quests: Record<string, Row> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const t = scan(defaultContentList(MW!)), rows = new Map(Object.entries(t.quests).map(([q, r]) => [q.toLowerCase(), r]));
  for (const [q, want] of Object.entries(ROWS)) {
    const { stages, branches, choices, roads, slips } = rows.get(q)!;
    assert.deepEqual({ stages, branches, choices, roads, slips }, { roads: undefined, ...want, slips: SLIPS[q] }, `${q}: the row written by hand above`);
  }
  play(buildEffectTables(t.refEffects as never, t.quests as never));
});
