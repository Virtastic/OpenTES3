// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 012): another player's spell bolt lands on a third player's screen as it does
// on the caster's: a mirrored bolt (OT3-517) used to vanish on contact with nothing played. The
// plan (mwmp/cosmetichit.hpp) is the visual half of vanilla's inflict for one Target effect: the
// hit static and sound on an actor it struck, the area static where it touched (scale 1, or area
// x 2 with the area sound), and nothing else. Compiled with the host c++; the wiring checks pin
// that projectilemanager.cpp plays it on contact and still never inflicts a cosmetic bolt.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'cosmetichit.hpp');
const PM = join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'projectilemanager.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(PM) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "cosmetichit.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    // Fire Bite on a mudcrab: the burst on the crab, the orb at the contact at scale 1, no area sound.
    auto a = MWMP::cosmeticHitPlan(2, 0, true);
    CHECK(a.hitOnTarget && a.spawnArea && a.areaScale == 1.f && !a.areaSound);
    // The same bolt into a wall: no actor, the orb still where it touched.
    auto b = MWMP::cosmeticHitPlan(2, 0, false);
    CHECK(!b.hitOnTarget && b.spawnArea && b.areaScale == 1.f && !b.areaSound);
    // A 10 ft fireball: the orb at 20, its sound; the burst on the actor struck too.
    auto c = MWMP::cosmeticHitPlan(2, 10, true);
    CHECK(c.hitOnTarget && c.spawnArea && c.areaScale == 20.f && c.areaSound);
    // Self and touch effects of the same spell show nothing where the bolt lands.
    auto d = MWMP::cosmeticHitPlan(0, 10, true);
    auto e = MWMP::cosmeticHitPlan(1, 0, true);
    CHECK(!d.hitOnTarget && !d.spawnArea && !d.areaSound && !e.hitOnTarget && !e.spawnArea);
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1063 finding 012: a mirrored bolt\'s contact shows vanilla\'s hit, area orb and area sound', opts, () => {
  const dir = tmpDir('cosmetichit-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1063 finding 012: the contact plays the plan, and a cosmetic bolt is still never inflicted', srcOpts, () => {
  const pm = readFileSync(PM, 'utf8');
  const branch = pm.slice(pm.indexOf('if (magicBoltState.mCosmetic)'), pm.indexOf('const Ptr caster = magicBoltState.getCaster();'));
  srcMatch(branch, /showCosmeticBoltHit\(magicBoltState, projectile->getTarget\(\),/);
  srcMatch(branch, /continue;/);
  srcNoMatch(branch, /inflict|CastSpell/, 'no effect is applied on an observer\'s screen');
  const fn = pm.slice(pm.indexOf('void ProjectileManager::showCosmeticBoltHit('), pm.indexOf('void ProjectileManager::launchCosmeticMagicBolt('));
  srcMatch(fn, /MWMP::cosmeticHitPlan\(info\.mData\.mRange, info\.mData\.mArea, onActor\)/);
  srcMatch(fn, /MWMechanics::playEffects\(target, \*effect, true\)/);
  srcMatch(fn, /world->spawnEffect\(/);
  srcNoMatch(fn, /inflict|applyMagicEffect|onHit/);
});
