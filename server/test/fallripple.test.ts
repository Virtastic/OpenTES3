// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1248 (WF2), ?fallripple=1: only bodies and arrows made rings in the water; now a waterfall that lands in it does. Checks: how
// a fall presses the water (mwrender/fallfoot.hpp ring(), compiled here), that the engine stamps the nearest ones round the player and
// none far off (the ripple map would never sleep), and that without the setting nothing is stamped.
// Which falls there are: fallfoam.test.ts. The page's part: outdoorlooks.test.ts. How it looks: s2009, look fallripple.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(MW) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) ? opts : { skip: 'play/ is not part of the server image' };

test('the ring: by the width of the fall, throbbing by three tenths, each fall in its own time', hasGpp ? opts : { skip: 'no g++' }, () => {
  const dir = tmpDir('fallripple-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include "${join(MW, 'fallfoot.hpp')}"
#include <cstdio>
using namespace MWRender::FallFoot;
int main() {
  for (float half : { 72.f, 48.f, 144.f, 2.f }) std::printf("%.1f ", ring({ 100, 200, 0, half }, 1, 0, 2.5f).mRadius);
  std::printf("\\n");
  // two falls of the Telvanni canton, side by side, for ten seconds: how strong, how often, how far apart; and one at half its share
  const Fall a{ 46522, -81930, -3, 72 }, b{ 46522, -81418, -3, 72 };
  float lo = 9, hi = 0, apart = 0, half = 0; int beats = 0; float last = 0.6f;
  for (int i = 0; i < 1000; ++i) { const float s = ring(a, 1, i * 0.01, 2.5f).mStrength; lo = std::min(lo, s); hi = std::max(hi, s); if (s >= 0.6f && last < 0.6f) ++beats; last = s;
    apart = std::max(apart, std::abs(s - ring(b, 1, i * 0.01, 2.5f).mStrength)); half = std::max(half, std::abs(ring(a, 0.5f, i * 0.01, 2.5f).mStrength - s / 2)); }
  std::printf("%.3f %.3f %d %.3f %.5f %.5f\\n", lo, hi, beats, apart, half, ring(a, 0, 1, 2.5f).mStrength);
  std::printf("%zu %zu %.0f %.0f\\n", sRings, sRingsLow, sRingFrom, sRingTo);
}
`);
  const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-Werror', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  const [radii, beat, caps] = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n') as [string, string, string];
  assert.equal(radii.trim(), '43.2 28.8 60.0 5.0', 'never wider than 60, never thinner than two texels');
  const [lo, hi, beats, apart, half, none] = beat.split(' ').map(Number) as [number, number, number, number, number, number];
  assert.ok(Math.abs(lo - 0.42) < 0.01 && Math.abs(hi - 0.78) < 0.01, beat);
  assert.ok(beats >= 19 && beats <= 31, `two to three a second: ${beats} in ten`);
  assert.ok(apart > 0.05, 'neighbours do not throb together');
  assert.ok(half < 0.001 && none === 0, 'a fall that is far off presses less, in the same time');
  const [most, low, from, to] = caps.split(' ').map(Number) as [number, number, number, number];
  assert.ok(most === 4 && low === 2 && from < 1024 && to > 1024 && to < 1280, 'gone before the end of the map (1,280), at work where the water shows it (1,024)');
});

test('the engine: only with the setting, only in a running game, round the player, two on the small map', opts, () => {
  const water = readFileSync(join(MW, 'water.cpp'), 'utf8');
  srcMatch(water, /if \(!paused\)\s*\{\s*mSimulation->update\(dt\);\s*if \(mRipples && Settings::water\(\)\.mWebFallRipples && !mWaterfalls\.empty\(\)\)/);
  srcMatch(water, /getRTTSize\(\) <= 512\)\s*stirWaterfalls<FallFoot::sRingsLow>\(\);\s*else\s*stirWaterfalls<FallFoot::sRings>\(\);/);
  srcMatch(water, /getPlayer\(\)\.getRefData\(\)\.getPosition\(\)[\s\S]{0,160}Nearest<Most> falls\(player\.x\(\), player\.y\(\), mTop, FallFoot::sRingFrom, FallFoot::sRingTo\);/);
  srcMatch(water, /mRipples->emit\(osg::Vec3f\(fall\.mX, fall\.mY, 0\.f\), stamp\.mRadius, stamp\.mStrength\);/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb fall ripples = false\n/);
});

test('the switch writes one settings line on every tier', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    const [off, on] = [0, 1].map((v) => bootPage(`?stream&tier=${tier}&fallripple=${v}`).text.split('\n'));
    assert.deepEqual([on!.filter((l) => !off!.includes(l)), off!.filter((l) => !on!.includes(l))], [['web fall ripples = true'], []], tier);
  }
});
