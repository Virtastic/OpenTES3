// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2065, finding 1475: Uryn Maren has to walk his way. On 60271e3a every leg counted as done before he was there; he spoke to his
// friend 15 seconds after the start, and the run took it for a walk. The judgement against that run's numbers and the retail script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, code, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const file = scenarioFile('s2065'), gone = skipWithout(file);
type P = { x: number; y: number };
type M = { WAY: Record<'co_6' | 'co_6a', [number, number][]>; FASTEST: number; walkWrong(q: string, path: P[], secs: number): string };
const load = async () => await scenarioExports(file!) as unknown as M;
/** Seen every 100 units on the straight lines between `at`. */
const seen = (at: [number, number][]): P[] => at.flatMap(([x, y], i) => {
  if (!i) return [{ x, y }];
  const [x0, y0] = at[i - 1]!, n = Math.max(1, Math.floor(Math.hypot(x - x0, y - y0) / 100));
  return Array.from({ length: n }, (_, k) => ({ x: x0 + (x - x0) * (k + 1) / n, y: y0 + (y - y0) * (k + 1) / n }));
});
const LEGS: [number, number][] = [[2473, 1423], [2432, 2176], [4264, 2250], [4440, 2404], [4481, 2850], [4790, 3416], [6004, 3418], [4790, 3416], [4450, 3929], [4439, 4739], [5181, 4727]];

test('s2065: the walk of 60271e3a is no walk, and a real one is', { skip: gone }, async () => {
  const m = await load();
  assert.match(m.walkWrong('co_6a', seen([[2473, 1423], [2432, 2176], [3800, 2230]]), 15), /never came to 6004,3418/, '15 s from 2473,1423');
  assert.equal(m.walkWrong('co_6a', seen(LEGS), 75), '', 'the whole way');
  assert.equal(m.walkWrong('co_6', seen([[2438, 849], ...LEGS.slice(1, 7)]), 45), '', "Falco's man goes to the ore only");
  assert.match(m.walkWrong('co_6a', seen(LEGS.slice(0, 7)), 60), /never came to 5181,4727/, 'he spoke at the ore');
  assert.match(m.walkWrong('co_6a', seen(LEGS), 15), /he was there after 15 s/, 'the whole way in 15 s: he was put there');
  assert.match(m.walkWrong('co_6a', [], 15), /not seen/);
});

test("s2065: the places are the script's, and nobody walks faster", { skip: gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Bloodmoon.esm') }, async () => {
  const m = await load(), { db } = await retail();
  const all = [...code(scriptOn(db, 'uryn maren').text).matchAll(/AITravel\s+(-?[\d.]+)\s+(-?[\d.]+)/gi)].map((x) => [Number(x[1]), Number(x[2])]);
  const falco = all.slice(0, 6), carnius = all.slice(6);
  assert.deepEqual([falco.length, carnius.length], [6, 10]);
  assert.deepEqual(m.WAY.co_6, [falco[5]]);
  assert.deepEqual(m.WAY.co_6a, [carnius[5], carnius[9]]);
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  let max = 0;
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) if (existsSync(join(MW!, f))) for (const r of readRecords(join(MW!, f)))
    if (r.type === 'GMST' && zstr(sub(r, 'NAME')) === 'fMaxWalkSpeed') max = sub(r, 'FLTV')!.readFloatLE(0);
  assert.equal(max, m.FASTEST);
});

// 24 December, 65b8c54f: the leader, for whom Uryn is gone, stood in the mine with B, and he never walked (finding 2270).
test('s2065: the leader is not in the mine when Uryn walks for B, and the short look takes the same steps', { skip: gone }, async () => {
  type St = { by?: string; cell?: string; alone?: boolean; stage?: number; q?: string; npc?: string; run?: unknown };
  const { STEPS, LEADER, SPEC } = await scenarioExports(file!) as unknown as { STEPS: St[]; LEADER: { steps: St[] }; SPEC: { steps: St[] } };
  assert.equal(SPEC.steps, STEPS);
  const i = STEPS.findIndex((s) => s.q === 'co_6a' && s.stage === 40), end = STEPS.findIndex((s) => s.q === 'co_6a' && s.stage === 50);
  assert.ok(i > 0 && end > i);
  assert.equal(STEPS[i]!.alone, true, 'only B goes in');
  assert.notEqual(STEPS.slice(0, i).filter((s) => s.cell).at(-1)!.cell, STEPS[i]!.cell, 'the leader stands elsewhere before');
  for (const s of STEPS.slice(i + 1, end + 1)) assert.equal(s.cell, undefined, 'nobody is put anywhere until he has walked');
  assert.deepEqual(LEADER.steps.slice(2, 4), STEPS.slice(i, i + 2));
  assert.equal(LEADER.steps.length, 5);
  assert.equal(typeof LEADER.steps[4]!.run, 'function');
});
