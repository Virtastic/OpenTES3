// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1515: dawn and dusk along a curve (mwworld/timeofdaycurve.hpp), run on the host over the retail clear-day keys.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WORLD = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwworld');
const here = existsSync(join(WORLD, 'timeofdaycurve.hpp'));
const cxx = here && spawnSync('g++', ['--version']).status === 0;

/** The curve at n + 1 even steps from t = 0 to 2, for each [before, middle, after]. */
function curves(keys: number[][], n: number): number[][] {
  const dir = tmpDir('todease-');
  writeFileSync(join(dir, 't.cpp'), `#include "timeofdaycurve.hpp"
#include <cstdio>
int main() { const float k[][3] = { ${keys.map((x) => `{ ${x.join(', ')} }`).join(', ')} };
  for (const auto& x : k) { for (int i = 0; i <= ${n}; ++i) std::printf("%.6g ", MWWorld::timeOfDayCurve(x[0], x[1], x[2], 2.f * i / ${n})); std::printf("\\n"); } }`);
  const c = spawnSync('g++', ['-std=c++20', '-I', WORLD, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  return spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.trim().split(' ').map(Number));
}

test('OT3-1515: the same three values at the same hours, no jump, no bend, no stall, never past a key', cxx ? {} : { skip: 'no g++ or no openmw/' }, () => {
  // clear sky, fog, ambient and sun: night, sunrise, day and day, sunset, night (openmw.cfg), a level one, a flat half
  const keys = [[9, 117, 95], [10, 141, 135], [11, 164, 203], [9, 255, 206], [11, 157, 255], [32, 47, 137], [42, 96, 160], [59, 242, 255], [176, 119, 238],
    [95, 56, 9], [203, 129, 11], [206, 255, 9], [255, 157, 11], [255, 255, 59], [238, 79, 176], [50, 50, 50], [10, 10, 90]];
  const n = 400, got = curves(keys, n);
  keys.forEach(([a, m, b], i) => {
    const v = got[i]!, what = `${a} ${m} ${b}`, span = Math.max(a!, m!, b!) - Math.min(a!, m!, b!);
    assert.deepEqual([v[0], v[n / 2], v[n]], [a, m, b], what);
    for (let k = 1; k <= n; k++) {
      const from = k <= n / 2 ? a! : m!, to = k <= n / 2 ? m! : b!;
      assert.ok((v[k]! - v[k - 1]!) * Math.sign(to - from) >= -1e-3, `${what}: goes back at ${k}`);
      if (k > 1) assert.ok(Math.abs(v[k]! - 2 * v[k - 1]! + v[k - 2]!) <= span * 0.0005, `${what}: bends at ${k}`); // two straight lines: up to 0.01
    }
    // a value that goes on in one direction does not stand still on the way (the first draft's fault)
    if ((m! - a!) * (b! - m!) > 0) assert.ok(Math.abs(v[n / 2 + 1]! - v[n / 2 - 1]!) >= 2 * (2 / n) * Math.min(Math.abs(m! - a!), Math.abs(b! - m!)) * 0.98, `${what}: stalls at the key`);
  });
});

test('OT3-1515: dawn and dusk both take the curve, only when the setting is on', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(join(WORLD, 'weather.cpp'), 'utf8');
  srcMatch(src, /mTimeSettings\.mEase = Settings::game\(\)\.mWebEaseTimeOfDay;/);
  srcMatch(src, /if \(timeSettings\.mEase && duration > 0\)\s+return timeOfDayCurve\(\s*mNightValue, mSunriseValue, mDayValue,/);
  srcMatch(src, /if \(timeSettings\.mEase && duration > 0\)\s+return timeOfDayCurve\(\s*mDayValue, mSunsetValue, mNightValue,/);
});
