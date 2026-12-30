// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1291, ?grit=1: streaks of the storm's own flake fly past the eye in ash and blight storms (mwrender/stormgrit.hpp, sky.cpp
// createStormGrit). The rules are run on the host; how it looks only a picture says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const RENDER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const here = existsSync(join(RENDER, 'stormgrit.hpp'));

const SIM = `#include "stormgrit.hpp"
#include <cstdio>
using namespace MWRender;
int main() {
  // The box is wrapped along the axes of the world; the storm, and so the place a streak is judged by, is turned with the wind.
  float side = 0, lens = 0, best = 0;
  for (int a = 0; a < 360; a += 5) for (int i = -60; i <= 60; ++i) for (int k = 0; k < 4; ++k) {
    const float t = a * 3.14159265f / 180, x = k < 2 ? (k ? 600.f : -600.f) : i * 10.f, y = k < 2 ? i * 10.f : (k == 2 ? 600.f : -600.f);
    const StormGrit::Vec p{ x * std::cos(t) - y * std::sin(t), x * std::sin(t) + y * std::cos(t), i * 5.f };
    side = std::max(side, StormGrit::seen(p));
  }
  for (int i = -60; i <= 60; ++i) { side = std::max(side, StormGrit::seen({ i * 10.f, 0, 300 })); side = std::max(side, StormGrit::seen({ 0, i * 10.f, -300 })); }
  float across = 0;
  for (int a = 0; a < 360; a += 10) for (int b = -80; b <= 80; b += 10) {
    const float t = a * 3.14159265f / 180, u = b * 3.14159265f / 180;
    const StormGrit::Vec d{ std::cos(t) * std::cos(u), std::sin(t) * std::cos(u), std::sin(u) };
    lens = std::max(lens, StormGrit::seen({ d[0] * 60, d[1] * 60, d[2] * 60 }));
    best = std::max(best, StormGrit::seen({ d[0] * 200, d[1] * 200, d[2] * 200 }));
    // osgParticle turns the side (1, 0, 0) about y by this angle: v * R, so to (cos, 0, -sin). It is square to the line of sight.
    const float turn = StormGrit::turn(d);
    across = std::max(across, std::abs(std::cos(turn) * d[0] - std::sin(turn) * d[2]));
  }
  std::printf("%g %g %g %g\\n", side, lens, best, across);
}
`;

test('no streak comes or goes in sight, none is on the lens, and each shows its face', here && hasGpp ? {} : { skip: 'no g++ or no openmw/' }, () => {
  const dir = tmpDir('grit-');
  writeFileSync(join(dir, 't.cpp'), SIM);
  const c = spawnSync(process.env['CXX'] || 'g++', ['-std=c++20', '-O1', '-I', RENDER, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr.slice(0, 2000));
  const out = spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout, [side, lens, best, across] = out.trim().split(' ').map(Number);
  assert.equal(side, 0, `at the sides of the box: ${out}`);
  assert.ok(lens! < 0.001 && best === 1, `on the lens nothing, at 200 units all of it: ${out}`);
  assert.ok(across! < 1e-4, `the face is to the eye: ${out}`);
});

test('ash and blight only, none by default, the game\'s own flake, and the shader of the rain', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const sky = readFileSync(join(RENDER, 'sky.cpp'), 'utf8'), at = sky.indexOf('void SkyManager::createStormGrit'), grit = sky.slice(at, sky.indexOf('\n    }\n', at));
  srcMatch(sky, /if \(Settings::shaders\(\)\.mWebStormGrit > 0 && storm\s+&& mCurrentParticleEffect != Settings::models\(\)\.mWeatherblizzard\.get\(\)\)/);
  assert.ok(sky.indexOf('createStormGrit(flakes)') < sky.indexOf('mSceneManager->recreateShaders(mParticleNode)'), 'before the storm gets its shaders');
  srcMatch(sky, /mParticleNode->removeChild\(mStormGrit\);\s+mStormGrit = nullptr;/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb storm grit = 0\n/);
  // A state of its own would be a WGSL module that is not baked: what decides on the shader is as in createRain.
  // But for the lamps, which only the rain takes, and only with ?rainlamps=1 (OT3-1232).
  const from = sky.indexOf('void SkyManager::createRain'), rain = sky.slice(from, sky.indexOf('\n    }\n', from));
  const state = (text: string) => [...text.matchAll(/(?:stateset|mat)->set(?!TextureAttribute)\w+\(.*\);|setUserValue\("(?!emissive|rainPointLighting)\w+", true\)/g)].map((m) => m[0]).sort();
  assert.ok(state(rain).length >= 9, 'the rain is read');
  assert.deepEqual(state(grit), state(rain));
  assert.ok(!grit.includes('rainPointLighting'), 'no lamps for the grit: that shader is not baked');
  assert.ok(!/getImage\(|\.dds/.test(grit), 'no picture but the flake\'s');
});
