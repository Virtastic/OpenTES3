// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// FRIENDS AT DIFFERENT STAGES OF ONE AND THE SAME LINE (partydrops.ts takingTurns), who take turns leading: one is ten stages and more ahead of the
// other; and an evening at whose half a third friend comes, and the first goes home. Nobody loses a stage, a thing or a person by it.
// TURNS_LINES=<part of names>, TURNS_SAY=1 tells the evening.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, skip } from './partydrops';
import { LINE } from './storylines';

const LINES = Object.entries(LINE).filter(([name]) => new RegExp(process.env.TURNS_LINES ?? '^(main|thieves)$').test(name));
for (const how of ['turns', 'relay'] as const) {
  test(how === 'turns' ? 'one friend is far ahead of the other in the same line, and they take turns leading' : 'a third friend comes at half of the evening, and the first goes home', { skip, timeout: 3_600_000 }, async (t) => {
    const table = await openTable(new RegExp(`^(${[...new Set(LINES.flatMap(([, l]) => l.map((x) => x.id)))].join('|')})$`, 'i'), undefined, true);
    try {
      const bad: string[] = [];
      await Promise.all(LINES.map(async ([name, line]) => {
        const third = Math.ceil(line.length / 3), said: string[] = [];
        const r = await table.takingTurns(line, how === 'turns' ? [third * 2, third >> 1] : [third, third, 0], how, (l) => said.push(l)).catch((e: Error) => ({ bad: [`threw ${e.stack?.slice(0, 400)}`], lost: [], turns: 0 }));
        if (process.env.TURNS_SAY) for (const l of said) t.diagnostic(`${name}: ${l}`);
        t.diagnostic(`${name}: ${r.turns} turns`);
        bad.push(...[...r.bad, ...r.lost].map((w) => `${name}: ${w}`));
      }));
      for (const w of table.withheld) t.diagnostic(`not handed over: ${w}`);
      assert.deepEqual(bad, []);
    } finally { await table.world.close(); }
  });
}

// The mace belongs to the last line of the stones (BM_Stones 80 to 100), and Tharsten has none for whoever stands at 100 already: a friend who
// is credited with that line has it from the credit; one who was not there comes back and asks for it.
test('the last line of the six stones: the friend beside has the mace with the credit, the friend who was away gets it from Tharsten', { skip, timeout: 600_000 }, async () => {
  const table = await openTable(/^bm_stones$/i, undefined, true);
  try {
    const plan = table.plans[0]!, things = ['bk_bm_aevar', 'bk_bm_stonemap', 'bm_mace_aevar_uni'], last = plan.steps.length - 1;
    assert.equal(plan.steps[last]!.stage, 100);
    for (const drop of [null, last]) {
      const had: Record<string, number>[] = [];
      assert.deepEqual(await table.run(plan, drop, false, (lead, mate) => had.push(lead, mate)), []);
      assert.deepEqual(had.map((g) => things.map((i) => g[i] ?? 0)), [[1, 1, 1], [1, 1, 1]], drop === null ? 'credited' : 'away');
    }
  } finally { await table.world.close(); }
});
