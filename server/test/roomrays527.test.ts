// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 527: THE GROUND BEFORE A WALKER IS ITS OWN ROOM'S. The sim peer holds every occupied interior in
// one physics world and they share coordinates (OT3-874). The ray that looks for the edge of a cliff was cast for
// nobody, so it met the floors of every other held room: Dagoth Ur's walkway had "ground" beyond its edge whenever a
// player stood in one of the 508 interiors with a piece near it, and he walked into the lava again (finding 144).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const have = existsSync(join(APPS, 'mwmechanics', 'aipackage.cpp'));
const src = have ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(APPS, p), 'utf8');

test('finding 527: every ray the AI casts for the ground names the walker', src, () => {
  for (const f of ['mwmechanics/aipackage.cpp', 'mwmechanics/aiwander.cpp', 'mwmechanics/pathfinding.cpp']) {
    const rays = read(f).match(/getDistToNearestRayHit\([^;]*/g) ?? [];
    assert.ok(rays.length > 0, f);
    for (const ray of rays) srcMatch(ray, /getDistToNearestRayHit\(\s*actor,/, `${f}: a ray for nobody meets every held room`);
  }
  srcMatch(read('mwworld/worldimp.cpp'), /float World::getDistToNearestRayHit\([\s\S]{0,900}?castRay\(from, to, \{ caster \}/);
  // Nor is a wanderer kept off a spot by somebody who stands in another room.
  srcMatch(read('mwphysics/hasspherecollisioncallback.hpp'), /mIgnore != nullptr && !sameRoom\(mIgnore, collisionObject\)/);
});

test('finding 527: what another room\'s floor did to the cliff guard (host c++)', !have ? src : spawnSync('g++', ['--version']).status === 0 ? {} : { skip: 'no g++' }, () => {
  const dir = tmpDir('roomrays-');
  writeFileSync(join(dir, 't.cpp'), `#include "${join(APPS, 'mwmp', 'ledgeguard.hpp')}"
#include <cstdio>
#include <limits>
#include <initializer_list>
using namespace MWMP::LedgeGuard;
int main() {
  // The walkway of Akulakhan's Chamber (ledgeguard_test.cpp) and, in another held room, a floor 40 units lower.
  const auto walkway = [](float, float y) { return y <= 3300.f ? -200.f : -3200.f; };
  const auto other = [](float, float y) { return y > 3000.f && y < 5000.f ? -240.f : -9999.f; };
  for (bool everyRoom : { false, true }) {
    const auto ground = [&](float x, float y, float zTop, float depth) -> float {
      float hit = std::numeric_limits<float>::quiet_NaN();
      for (float z : { walkway(x, y), everyRoom ? other(x, y) : -9999.f })
        if (z <= zTop && zTop - z < depth && !(hit >= z)) hit = z;
      return hit;
    };
    bool cut = false, none = false;
    clampLeg({ 0, 2590, -180 }, { 0, 3870, -250 }, ground, cut, none);
    std::printf("%s: %s\\n", everyRoom ? "every held room" : "his own room", cut ? "stops at the edge" : "walks on");
  }
}`);
  execFileSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'),
    ['his own room: stops at the edge', 'every held room: walks on']);
});
