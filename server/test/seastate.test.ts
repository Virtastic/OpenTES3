// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2066: the sea follows the weather's wind, and the far sea does not tile. The numbers
// (waterlook.hpp Sea) are compiled and run on the host; the shader and the wiring are checked as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw/apps/openmw/mwrender');
const hpp = join(MW, 'waterlook.hpp');
const FRAG = [join(ROOT, 'openmw/files/shaders/compatibility/water.frag'), join(ROOT, 'fsroot/resources/shaders/compatibility/water.frag')];
const eng = existsSync(hpp) ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGpp = ((): boolean => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const host = existsSync(hpp) && hasGpp ? {} : { skip: 'no openmw/ or no g++' };

function runHost(body: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'seastate-'));
  writeFileSync(join(dir, 't.cpp'), `#include "${hpp}"\n#include <cstdio>\nusing namespace MWRender::WaterLook;\nint main() {\n${body}\n}`);
  execFileSync('g++', ['-std=c++17', join(dir, 't.cpp'), '-o', join(dir, 't')]);
  return execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n');
}

test('the sea state by weather: the original wind speeds, calm water in enclosed swamp and indoors', host, () => {
  // Clear .1, Cloudy .2, Rain .3, Thunderstorm .5, Ashstorm .8, Blight and Blizzard .9 (Morrowind.ini)
  const out = runHost(`
  for (float w : { 0.f, 0.1f, 0.2f, 0.3f, 0.5f, 0.8f, 0.9f }) std::printf("%.2f ", seaStateFor(w, 0.f, false));
  std::printf("\\n%.2f %.2f %.2f\\n", seaStateFor(0.8f, 1.f, false), seaStateFor(0.8f, 0.5f, false), seaStateFor(0.8f, 0.f, true));`);
  assert.deepEqual(out.map((l) => l.trim()), ['0.00 0.00 0.00 0.17 0.50 1.00 1.00', '0.15 0.57 0.00']);
});

test('OT3-2528: the surf follows the wind and the open water: none in calm weather, on a pond next to none, in a storm at the coast all of it', host, () => {
  const out = runHost(`
  for (float w : { 0.f, 0.1f, 0.2f, 0.3f, 0.5f, 0.8f, 0.9f }) std::printf("%.2f ", surfFor(w, 2, false));
  std::printf("\\n"); for (int open : { 0, 1, 2, 3, 8 }) std::printf("%.2f ", surfFor(0.9f, open, false));
  std::printf("\\n%.2f\\n", surfFor(0.9f, 8, true));`);
  assert.deepEqual(out.map((l) => l.trim()), ['0.00 0.00 0.00 0.26 1.00 1.00 1.00', '0.20 0.60 1.00 1.00 1.00', '0.00']);
});

test('OT3-2528: the engine sends the surf, not a constant 1, and looks at the water around the camera in every region', eng, () => {
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /mWaterSurf = WaterLook::approach\(mWaterSurf, WaterLook::surfFor\(mSky->getBaseWindSpeed\(\), mWaterOpen, interior\), t, 4\.f\);/, 'eased as the sea is');
  srcMatch(rm, /foam \? mWaterSurf : 0\.f,/);
  srcMatch(rm, /mWaterOpen = WaterLook::openDirections\(land, /);
});

test('a weather change never makes the water race: the wave travel is added up, not speed times the clock', host, () => {
  // Three hours in, the wind goes from Clear to Ashstorm and back. The travel's rate must stay between
  // the calm speed (0.2) and the storm's (0.6) on every frame, whatever the clock says.
  const out = runHost(`
  Sea sea; double t = 10800, last = 0; float lo = 9, hi = 0, stormy = 0; const float dt = 1.f / 60.f;
  auto travel = [&] { return t * kSeaCalmSpeed + sea.mExtra; };
  sea.step(0.f, 0.f, true); last = travel();
  for (int i = 0; i < 60 * 120; ++i) {
    const float target = i > 60 * 20 && i < 60 * 70 ? 1.f : 0.f;
    t += dt; sea.step(target, dt, false);
    const double now = travel(); const float rate = float((now - last) / dt); last = now;
    if (rate < lo) lo = rate; if (rate > hi) hi = rate; if (i == 60 * 69) stormy = sea.mState;
  }
  std::printf("%.2f %.2f %.2f %.2f\\n", lo, hi, stormy, sea.mState);
  Sea calm; calm.step(0.f, 0.f, true); for (int i = 0; i < 1000; ++i) calm.step(0.f, dt, false);
  std::printf("%g %g\\n", calm.mState, calm.mExtra);
  Sea load; load.step(1.f, 0.f, true); std::printf("%g\\n", load.mState);`);
  assert.equal(out[0], '0.20 0.60 1.00 0.00');
  assert.equal(out[1], '0 0', 'calm water adds nothing: the picture before this look');
  assert.equal(out[2], '1', 'a load into a storm starts stormy');
});

test('water.frag: the state scales the waves, off or calm is the old arithmetic, one far read in a uniform branch', eng, () => {
  const [a, b] = FRAG.map((f) => readFileSync(f, 'utf8').replace(/^(\/\/ (?:Modified by|See WASM).*\n)+/, ''));
  assert.equal(a, b, 'the two shader trees match');
  srcMatch(a!, /uniform vec4 waterSea;/);
  srcMatch(a!, /WIND_DIR \* \(\(time \* WIND_SPEED \+ sign\(time\) \* waterSea\.y\) \* speed\)/, 'the extra travel is a uniform, never a speed times the clock');
  assert.doesNotMatch(a!, /time \* \(?seaWind/);
  srcMatch(a!, /vec2 bigWaves = BIG_WAVES \* \(1\.0 \+ 1\.5 \* waterSea\.x\);/);
  srcMatch(a!, /float bump = max\(mix\(BUMP,BUMP_RAIN,rainIntensity\), BUMP \* \(1\.0 \+ 1\.2 \* waterSea\.x\)\);/);
  srcMatch(a!, /if \(waterSea\.z > 0\.5\)\s*\{[^}]*texture2D\(normalMap/, 'the far read is inside a branch on a uniform (WGSL: uniform control flow)');
});

test('water.cpp and renderingmanager.cpp: the uniform is always declared, set each frame, and 0 when the look is off', eng, () => {
  const w = readFileSync(join(MW, 'water.cpp'), 'utf8'), rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  srcMatch(w, /addUniform\(new osg::Uniform\("waterSea", osg::Vec4f\(\)\)\)/);
  srcMatch(w, /getUniform\("waterSea"\)\)\s*u->set\(mLook\.mSea\);/);
  srcMatch(rm, /mWaterSea\.step\(seaLevel > 0 \? WaterLook::seaStateFor\(mSky->getBaseWindSpeed\(\), mWaterSwampTarget, interior\) : 0\.f/);
  srcMatch(readFileSync(join(ROOT, 'openmw/files/settings-default.cfg'), 'utf8'), /^web sea state = 0$/m);
});
