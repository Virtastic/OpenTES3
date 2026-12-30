// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2455 (OT3-3682, finding 2678) without a browser: its calendar is the server's, its judge, and that the hours it rests lie on the right side of the next worsening.
// The disease itself is pinned by s2213plan.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { calendarAfter } from '../src/core/worldtime';

type Attrs = Record<string, number>;
interface Scen {
  AWAY_DAYS: number; ILL_H: number; REST: Record<string, [number, number][]>;
  later(t: { gameHour: number; day: number; month: number; year: number }, days: number): object;
  worsenings(b: Attrs, n: Attrs): number | null; judge(b: Attrs, n: Attrs, want: number): string | null;
}
const file = scenarioFile('s2455'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2455: its parts, and the calendar it writes is the server\'s', { skip: gone }, async () => {
  await checkParts('s2455');
  const { later } = await load();
  for (const t of [{ gameHour: 9, day: 16, month: 8, year: 427 }, { gameHour: 9, day: 27, month: 2, year: 427 }, { gameHour: 23, day: 28, month: 12, year: 427 }]) {
    assert.deepEqual(later({ ...t }, 6), { ...t, ...calendarAfter(t, 6 * 24) });
  }
});

test('s2455: what is right and what is not', { skip: gone }, async () => {
  const { judge, worsenings } = await load();
  const up = ['strength', 'endurance'], down = ['intelligence', 'willpower', 'speed', 'personality'];
  const before = Object.fromEntries([...up, ...down].map((a) => [a, 40]));
  const now = (g: number, l: number) => Object.fromEntries([...up.map((a) => [a, 40 + g]), ...down.map((a) => [a, 40 - l])]);
  assert.equal(judge(before, now(1, 1), 0), null, 'ill, nothing has worsened');
  assert.equal(worsenings(before, now(7, 7)), 6);
  assert.match(judge(before, now(7, 7), 0)!, /^6 worsenings where 0 were due$/, 'without the mend');
  assert.match(judge(before, now(1, 1), 1)!, /^0 worsenings where 1 were due$/, 'a disease that stands still for ever');
  assert.match(judge(before, now(0, 0), 0)!, /^the disease is gone$/, 'the disease was lost');
  assert.match(judge(before, now(2, 1), 1)!, /do not agree/);
});

test('s2455: the hours lie on the right side of each worsening, by the server\'s own rule where it is there', { skip: gone }, async () => {
  const { REST, ILL_H, AWAY_DAYS } = await load(), rule = join(ROOT, 'server/src/core/corpruswait.ts');
  const seen = 1_000 + ILL_H, next = 1_000 + 24, now = seen + 24 * AWAY_DAYS;
  const due = existsSync(rule) ? (await import(rule) as { corprusDue(n: number, now: number, seen?: number): number }).corprusDue : null;
  for (const [no, first] of [['267801', now + 24 - ILL_H], ['267802', now + 24]] as const) {
    if (due) assert.equal(due(next, now, no === '267801' ? seen : undefined), first);
    let h = now;
    for (const [rested, want] of REST[no]!) {
      h += rested;
      assert.equal(h < first ? 0 : 1 + Math.floor((h - first) / 24), want, `${no}: ${h - now} hours after the login`);
      assert.ok(Math.abs(h - first) >= 1, 'too close to call');
    }
    assert.equal(REST[no]!.at(-1)![1], 1, 'and not twice');
  }
  assert.ok(now > next + 24 * 4, 'without the mend several are overdue at the login');
});
