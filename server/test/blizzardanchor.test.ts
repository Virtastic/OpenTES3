// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1651: the blizzard's flakes hold their place in the world while the player walks (mwrender/stormanchor.hpp).
// The rule is run on the host over the storm meshes/blizzard.nif describes; the retail part checks those numbers.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const RENDER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const DATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata');
const here = existsSync(join(RENDER, 'stormanchor.hpp'));
const cxx = here && spawnSync('g++', ['--version']).status === 0;
const opts = here ? {} : { skip: 'openmw/ is not part of the server image' };

// Both emitters: place upwind and height, tilt of the band, speed, size of the push; 300 flakes a second for 13.3 s.
const SIM = `#include "stormanchor.hpp"
#include <cstdio>
#include <random>
#include <vector>
using namespace MWRender::StormAnchor;
struct Flake { float x, y, vx, age, wx, wy; };
int main() {
  // the player runs 600 units a second: standing, across the wind, upwind, downwind, slantwise; the wind blows to -x
  const float runs[][2] = { {0,0}, {0,600}, {600,0}, {-600,0}, {424,424} };
  for (int anchored = 0; anchored < 2; ++anchored) for (const auto& run : runs) {
    std::mt19937 rng(7); std::uniform_real_distribution<float> u(-0.5f, 0.5f);
    std::vector<Flake> all; const float dt = 1.f / 30.f; double near = 0, left = 0, right = 0, slip = 0; long n = 0, frames = 0;
    for (int f = 0; f < 30 * 40; ++f) {
      const float mx = run[0] * dt, my = run[1] * dt;
      for (int i = 0; i < 10; ++i) all.push_back({ 2560 + u(rng) * 3072 * 0.94f, u(rng) * 2048, -210 * 0.94f, 0, 0, 0 });
      for (auto& p : all) {
        const float bx = p.x, by = p.y;
        p.vx -= 288 * dt; p.x += p.vx * dt; p.age += dt;
        if (anchored) hold(p.x, p.y, mx, my, 0, 1);
        // what the flake did in the world beside being blown (a wrap apart)
        const float wy = p.y - by + my, wx = p.x - bx + mx - p.vx * dt;
        if (f > 600 && std::abs(p.x) < 1000 && std::abs(wy) < 500) { slip += std::hypot(wx, wy) / dt; ++n; }
      }
      std::erase_if(all, [](const Flake& p) { return p.age > 13.33f; });
      if (f > 600) { ++frames; for (auto& p : all) if (std::abs(p.x) < 1000 && std::abs(p.y) < 1000) { ++near; (p.y < 0 ? left : right) += 1; } }
    }
    std::printf("%d %g %g %.1f %.3f %.1f\\n", anchored, run[0], run[1], near / frames, left / (left + right), slip / n);
  }
  float x = 100, y = 900; hold(x, y, 60000, 0, 0, 1); std::printf("jump %g %g\\n", x, y);
  x = 0; y = 1000; hold(x, y, 0, -100, 0, 1); std::printf("wrap %g %g\\n", x, y);
}
`;

test('OT3-1651: flakes stay where they are in the world while the player runs, and none are missing on any side', cxx ? {} : { skip: 'no g++ or no openmw/' }, () => {
  const dir = tmpDir('blizzard-');
  writeFileSync(join(dir, 't.cpp'), SIM);
  const c = spawnSync('g++', ['-std=c++20', '-O1', '-I', RENDER, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  const lines = spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout.trim().split('\n');
  const rows = lines.slice(0, 10).map((l) => l.split(' ').map(Number));
  const standing = rows[0]![3]!;
  for (const [anchored, vx, vy, near, left, slip] of rows as number[][]) {
    const run = Math.hypot(vx!, vy!), what = `${anchored ? 'held' : 'as it was'}, running ${vx},${vy}: ${near} near (standing ${standing}), ${left} on the left, slip ${slip}`;
    if (!anchored) { assert.ok(Math.abs(slip! - run) < 1, what); continue; } // rides with the player at their own speed
    assert.ok(slip! < 1, what);
    assert.ok(near! > standing * 0.6 && near! < standing * 1.7, what);
    assert.ok(Math.abs(left! - 0.5) < 0.05, what);
  }
  assert.equal(rows[5]![3], standing, 'a player who stands sees the storm as before');
  assert.deepEqual(lines.slice(10), ['jump 100 900', 'wrap 0 -948']);
});

test('OT3-1651: only the blizzard gets the rule, and only when the setting is on', opts, () => {
  srcMatch(readFileSync(join(RENDER, 'sky.cpp'), 'utf8'),
    /else if \(Settings::game\(\)\.mWebBlizzardAnchor\s+&& mCurrentParticleEffect == Settings::models\(\)\.mWeatherblizzard\.get\(\)\)\s+program->addOperator\(new StormAnchorOperator\(mCamera, mParticleNode\)\);/);
});

const bsa = join(DATA, 'Bloodmoon.bsa');
test('OT3-1651: the retail blizzard is the storm of this test: two emitters 2048 wide, flakes that live 13.3 s', here && existsSync(bsa) ? {} : { skip: 'needs the retail data' }, async () => {
  const { openArchives } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs'));
  const b: Buffer = openArchives([bsa]).read('meshes\\blizzard.nif'), s = b.toString('latin1'), found: number[][] = [];
  for (let at = s.indexOf('NiParticleSystemController'); at >= 0; at = s.indexOf('NiParticleSystemController', at + 1)) {
    const f = (o: number) => Math.round(b.readFloatLE(at + 26 + o) * 100) / 100;
    found.push([f(26), f(95), f(105), f(109)]); // speed, life, the emitter's box across and along
  }
  assert.deepEqual(found, [[210, 13.33, 2048, 3072], [300, 13.33, 2048, 3072]]);
});
