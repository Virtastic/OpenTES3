// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3778 (?lowsky=1&lownight=1): what open ground gets of a clear night's light, hour by hour, against the original, whose unseen sun stands
// at (400 orbit, -75, 100). With the engine's own functions (mwworld/nightlight.hpp), on low (a beam) and on medium and high (the moon, or the sky without him).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage, hasPage } from './outdoorpage';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), APP = join(REPO, 'openmw', 'apps', 'openmw');
const opts = hasPage && existsSync(APP) ? {} : { skip: 'openmw/ and play/ are not part of the server image' };
const HOURS = Array.from({ length: 200 }, (_, i) => (20 + i / 20) % 24); // 20:00 to 6:00, every three minutes
const original = (h: number): number => { const x = 400 * ((2 * ((h + 4) % 24)) / 10 - 1); return 100 / Math.hypot(x, 75, 100); };

/** [low, no moon, a full moon at `moonUp`] at each hour; `on`: the switch. null without a compiler. */
function ground(on: boolean, moonUp = 0.9): [number, number, number][] | null {
  const dir = tmpDir('omw-lownight-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f');
  writeFileSync(src, `#include "${join(APP, 'mwworld', 'nightlight.hpp')}"
#include <cstdio>
using namespace MWWorld::NightLight;
int main(){ float h; while(std::scanf("%f",&h)==1){
  const float orbit=2.f*std::fmod(h+4.f,24.f)/10.f-1.f, x=400.f*orbit, matched=400.f-std::abs(x), share=${on ? 'handover(h,6.f,20.f)' : '0.f'};
  const float z=unseenHeight(matched,100.f,share), up=z/std::sqrt(x*x+75.f*75.f+z*z), sky=skyOfHour(orbit);
  auto got=[&](float moon,float direct){ const Sunk s=sinkSky(direct,sky); return keepGround(up,1.f,moon,direct,sky)*s.mLight*onGround(moon,s.mDirectness); };
  std::printf("%.5f %.5f %.5f\\n",up,got(1.f,0.f),got(${moonUp}f,handover(h,6.f,20.f))); } }
`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const out = spawnSync(exe, [], { input: HOURS.join('\n'), encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number) as [number, number, number]);
  assert.equal(out.length, HOURS.length);
  return out;
}

test('from half an hour after nightfall the ground has the original\'s light on every tier; a high moon gives more, never less; nothing jumps', opts, (t) => {
  const now = ground(false), low = ground(true);
  if (!now || !low) return t.skip('no host C++ compiler');
  const at = (h: number): number => HOURS.findIndex((x) => Math.abs(x - h) < 1e-9);
  for (const k of [0, 1]) assert.ok(now[at(23)]![k]! > 0.79 && now[at(1)]![k]! > 0.97, 'today: 0.81 at 23:00 and 0.98 at 1:00, with lowsky as well');
  HOURS.forEach((h, i) => {
    const [beam, moonless, moonlit] = low[i]!, want = original(h);
    if (h >= 20.5 || h <= 5.5) {
      assert.ok(Math.abs(beam - want) < 1e-3, `${h}, low: ${beam}, the original ${want}`);
      assert.ok(Math.abs(moonless - want) < 1e-3, `${h}, without a moon: ${moonless}, the original ${want}`);
    }
    assert.ok(moonlit > want - 1e-3 && moonlit <= Math.max(0.901, want + 1e-3), `${h}, a full moon: ${moonlit}`);
    if (i) for (const k of [0, 1, 2]) assert.ok(Math.abs(low[i]![k]! - low[i - 1]![k]!) < 0.1, `${h}: three minutes change ${low[i - 1]![k]} to ${low[i]![k]}`);
  });
  // both ends of the night: the beam of the evening is level there, as the sun that hands over to it
  for (const i of [0, HOURS.length - 1]) assert.ok(low[i]![0] < 0.06 && Math.abs(low[i]![0] - now[i]![0]) < 0.06, 'no jump into the night and out of it');
});

test('the engine: at night alone, only beside lowsky and the weather light, and the disc in the sky stays; off by default', opts, () => {
  const rm = readFileSync(join(APP, 'mwrender', 'renderingmanager.cpp'), 'utf8'), wx = readFileSync(join(APP, 'mwworld', 'weather.cpp'), 'utf8');
  srcMatch(wx, /const bool lowNight = isNight && Settings::shaders\(\)\.mWebLowNight && Settings::shaders\(\)\.mWebLowSky\s*&& Settings::shaders\(\)\.mWeatherLight;\s*mRendering\.setSunDirection\(sunDir,\s*lowNight \? NightLight::handover\(time\.getHour\(\), mSunriseTime, mTimeSettings\.mNightStart\) : 0\.f\);/);
  srcMatch(rm, /if \(lowNight > 0\.f\)\s*sunlightPos\.z\(\) = MWWorld::NightLight::unseenHeight\(sunlightPos\.z\(\), -direction\.z\(\), lowNight\);/);
  srcMatch(rm, /mSky->setSunDirection\(position\);\s*mPostProcessor->getStateUpdater\(\)->setSunPos\(osg::Vec4f\(position, 0\.f\), mNight\);/);
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web low night = false$/m);
  for (const tier of ['low', 'mid', 'high'])
    assert.deepEqual(['', '&lowsky=1&lownight=1'].map((q) => bootPage(`?stream&tier=${tier}${q}`).cfg.get('Shaders/web low night')), [undefined, 'true'], tier);
});
