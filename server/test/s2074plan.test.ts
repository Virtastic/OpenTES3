// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2074 (finding 2627, CO_10 with a friend) without a browser: who strikes when, and what the pages' logs say of a rise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2074'), gone = skipWithout(file);
type Ev = { t: number; id: string; what: string };

test('s2074: on the managed peer, no hook for CO_10 30, with a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(file!);
  assert.equal(m['managedPeer'], true);
  const text = readFileSync(file!, 'utf8');
  srcNoMatch(text, /seamStage\(ctx, \w+, QUEST, (?!20\b)/, 'only stage 20 is set by hook');
  srcMatch(journeyText(), journeyRow('s2074'), 'JOURNEY.md has the s2074 row');
});

test('s2074: the two strike in turn when she stood long enough on both pages, or one alone after 20 s', { skip: gone }, async () => {
  const { striker } = await scenarioExports(file!) as unknown as { striker: (s: number[], turn: number, pace: number, sinceBlow: number) => number };
  assert.equal(striker([9_000, 8_500], 1, 8_000, 60_000), 1);
  assert.equal(striker([9_000, 7_000], 0, 8_000, 60_000), -1, 'not yet on the second page');
  assert.equal(striker([9_000, 8_500], 0, 8_000, 3_000), -1, 'the last blow is too fresh');
  assert.equal(striker([-1, 12_000], 0, 8_000, 60_000), -1);
  assert.equal(striker([-1, 21_000], 0, 8_000, 60_000), 1, 'she stands only for the second one');
  assert.equal(striker([-1, -1], 0, 8_000, 60_000), -1);
});

test('s2074: from a death to the word of the rise, by the page\'s own log', { skip: gone }, async () => {
  const { pageStory, untilTheRise } = await scenarioExports(file!) as unknown as { pageStory: (l: string[]) => Ev[]; untilTheRise: (s: Ev[], id: string) => object[] };
  const g = 'Global[scripts/mp/global.lua]:\t[mp]', story = pageStory([
    '[log] [16:03:28.540 I] [mp] OnDeath taken: "BM_spriggan_co1" script "ColonySpriggan1"',
    `[log] [16:03:29.713 I] ${g} revive applied: bm_spriggan_co1`,
    '[log] [16:03:40.000 I] [mp] OnDeath taken: "BM_spriggan_co2" script "ColonySpriggan2"',
    `[log] [16:03:41.900 I] ${g} actor bm_spriggan_co2 alive on its holder (hp 200.0), dead here: stood up`,
    '[log] [16:03:41.910 I] [mp] revive locals reset: "BM_spriggan_co2"',
    `[log] [16:03:42.000 I] ${g} revive applied: melar baram`,
    '[log] [16:03:50.000 I] [mp] OnDeath taken: "BM_spriggan_co2" script "ColonySpriggan2"',
    `[log] [16:03:51.850 I] ${g} revive applied (queued): bm_spriggan_co2`,
  ]);
  assert.deepEqual(story.map((e) => `${e.id.slice(-3)} ${e.what}`), ['co1 death', 'co1 revive', 'co2 death', 'co2 health', 'co2 reset', 'co2 death', 'co2 revive']);
  assert.deepEqual(untilTheRise(story, 'bm_spriggan_co1'), [{ ms: 1_173, by: 'revive' }]);
  assert.deepEqual(untilTheRise(story, 'bm_spriggan_co2'), [{ ms: 1_900, by: 'health' }, { ms: 1_850, by: 'revive' }]);
  assert.deepEqual(untilTheRise([{ t: 86_399_500, id: 'x', what: 'death' }, { t: 1_300, id: 'x', what: 'revive' }], 'x'), [{ ms: 1_800, by: 'revive' }], 'over midnight');
});

type Order = { from: string; script: string };
type Row = { name: string; stood: number; deaths: number; up: boolean };
type One = { id: string; reached: boolean; rows: Row[]; orders: Order[] };
type Judge = (x: { four: One[]; resets: string[]; rises: { ms: number; by: string }[] }) => { wrong: string[]; open: string[] };
const row = (name: string, x: Partial<Row> = {}): Row => ({ name, stood: 3, deaths: 3, up: false, ...x });
const orders = (from: string, n: number, script = 'ColonySpriggan1'): Order[] => Array.from({ length: n }, () => ({ from, script }));
const one = (x: Partial<One> = {}): One => ({ id: 'bm_spriggan_co1', reached: true, rows: [row('a'), row('b')], orders: [...orders('a', 2), ...orders('b', 2)], ...x });
const late = [{ ms: 1_820, by: 'revive' }];

test('s2074: two orders from each page, none of the rescue, no count set back; without a late rise nothing is judged', { skip: gone }, async () => {
  const { judgeCount: j } = await scenarioExports(file!) as unknown as { judgeCount: Judge };
  assert.deepEqual(j({ four: [one()], resets: [], rises: late }), { wrong: [], open: [] });
  const quick = j({ four: [one()], resets: [], rises: [{ ms: 1_173, by: 'revive' }, { ms: 1_500, by: 'health' }] });
  assert.deepEqual([quick.wrong.length, quick.open.length], [0, 1], 'a quick line proves nothing');
  assert.match(quick.open[0]!, /no rise came later than 1\.5 s/);
  assert.match(j({ four: [one()], resets: ['bm_spriggan_co1 on a'], rises: late }).wrong.join(), /set back: bm_spriggan_co1 on a/);
  assert.match(j({ four: [one({ orders: [...orders('a', 3), ...orders('b', 2)] })], resets: [], rises: late }).wrong.join(), /3 Resurrect orders from a/, 'a third order, though nobody saw a fourth life');
  assert.match(j({ four: [one({ orders: [...orders('a', 2), ...orders('b', 1)] })], resets: [], rises: late }).wrong.join(), /1 Resurrect orders from b, not 2/);
  const saved = one({ orders: [...orders('a', 2), ...orders('b', 2), ...orders('a', 1, 'colonyspriggan1')] });
  assert.match(j({ four: [saved], resets: [], rises: late }).wrong.join(), /rescue had to raise her 1/);
  assert.match(j({ four: [one({ rows: [row('a', { stood: 4 }), row('b')] })], resets: [], rises: late }).wrong.join(), /stand 4 times/);
});

test('s2074: a blow that never landed, and a spriggan nobody came to, are NOT JUDGED; a count set back is red all the same', { skip: gone }, async () => {
  const { judgeCount: j } = await scenarioExports(file!) as unknown as { judgeCount: Judge };
  const stands = one({ rows: [row('a', { deaths: 2, up: true }), row('b', { deaths: 2, up: true })] });
  const never = one({ reached: false, rows: [row('a', { stood: 0, deaths: 0 }), row('b', { stood: 0, deaths: 0 })], orders: [] });
  for (const x of [stands, never]) assert.deepEqual([j({ four: [x], resets: [], rises: late }).wrong.length, j({ four: [x], resets: [], rises: late }).open.length], [0, 1]);
  assert.equal(j({ four: [stands], resets: ['bm_spriggan_co1 on b'], rises: late }).wrong.length, 1);
});

test('s2074: every line is slow enough for the fault, on the simulator\'s side too', { skip: gone }, async () => {
  const m = await scenarioExports(file!) as unknown as { RTT_MS: number; LATE_MS: number; serverEnv: () => Record<string, string> };
  const env = m.serverEnv();
  assert.equal(env['OMWMP_NET_DELAY_MS'], String(m.RTT_MS));
  assert.equal(env['OMWMP_NET_DELAY_PEER'], undefined, 'the simulator\'s line is held too');
  assert.ok(1_000 + 2 * m.RTT_MS > m.LATE_MS + 200, 'her script\'s second and two round trips are past the guard, with something to spare');
});

const lua = join(ROOT, 'openmw/files/data/scripts/mp/actors.lua'), cpp = join(ROOT, 'openmw/apps/openmw/mwmp/luabindings.cpp');
test('s2074: the guard and the lines it reads are the ones of the page', { skip: existsSync(lua) && existsSync(cpp) ? gone : 'no engine tree' }, async () => {
  const src = readFileSync(lua, 'utf8'), { LATE_MS } = await scenarioExports(file!) as unknown as { LATE_MS: number };
  assert.equal(Number(/STATS_REVIVE_GUARD_S = \d+, ([\d.]+)/.exec(src)?.[1]) * 1000, LATE_MS);
  for (const line of ["'[mp] revive applied: '", "'[mp] revive applied (queued): '", '[mp] actor %s alive on its holder']) assert.ok(src.includes(line), line);
  assert.ok(readFileSync(cpp, 'utf8').includes('"[mp] revive locals reset: "'));
});
