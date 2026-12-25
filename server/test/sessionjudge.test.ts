// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1980: the verdict of the 60-minute session (wasm-build/session-judge.mjs, s1921) finds the
// slowdown seen live and does not cry at noise, a busier street or a missing reading.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'session-judge.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not here (the peer image builds server/ alone)';

interface Sample { frameMs: number; draws: number; fps: number; jsMb: number; usedMb: number; phase: Record<string, number> }
const STOPS = ['town', 'guild', 'tomb'];
/** Eight laps of 7.5 minutes; `ms(min, lap, stop)` is the engine's frame, the rest is steady. */
async function session(ms: (min: number, lap: number, stop: string) => number, more: (lap: number, stop: string) => Partial<Sample> = () => ({})) {
  const { visitRow, judge } = await import(pathToFileURL(FILE).href);
  const visits = [];
  for (let lap = 1; lap <= 8; lap++) for (const [i, stop] of STOPS.entries()) {
    const min = (lap - 1) * 7.5 + i * 2;
    const samples = Array.from({ length: 10 }, (_, n) => {
      const f = ms(min, lap, stop) * (1 + ((n % 3) - 1) * 0.08);
      return { frameMs: f, draws: 400 + n, fps: 60, jsMb: 200 + n * 15, usedMb: 700, phase: { cull: 2, lua: f - 3 }, ...more(lap, stop) };
    });
    visits.push(visitRow(lap, stop, min, samples));
  }
  return judge(visits);
}

test('a level hour passes, noise and all', { skip }, async () => {
  const v = await session((_m, lap) => 9 * (lap % 2 ? 1.1 : 0.95));
  assert.deepEqual(v.failures, []);
  assert.equal(v.pass, true);
});

test('the live slowdown of 2026-12-21 (57 + 1.546 t under the root) fails and names what grew', { skip }, async () => {
  const v = await session((min) => Math.sqrt(57 + 1.546 * min * 60));
  assert.equal(v.pass, false);
  assert.equal(v.failures.length, STOPS.length);
  assert.match(v.failures[0], /^town: .*grew: \{"lua":/);
});

test('a busier street is not a slower game; if most stops are, the run says it could not judge', { skip }, async () => {
  const one = await session((_m, lap, stop) => (stop === 'town' && lap > 6 ? 20 : 9), (lap, stop) => (stop === 'town' && lap > 6 ? { draws: 900 } : {}));
  assert.deepEqual(one.failures, []);
  const all = await session(() => 9, (lap) => (lap > 6 ? { draws: 900 } : {}));
  assert.match(all.failures.join(), /only 0 of 3 stops could be compared/);
});

test('memory that keeps climbing fails; no reading at all is not a pass', { skip }, async () => {
  const up = await session(() => 9, (lap) => ({ usedMb: 700 + lap * 40 }));
  assert.match(up.failures.join(), /usedMb: 780 -> 980 MB/);
  const none = await session(() => 9, () => ({ usedMb: NaN, jsMb: NaN }));
  assert.match(none.failures.join(), /no memory reading/);
});
