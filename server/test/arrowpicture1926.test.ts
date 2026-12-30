// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1926 (OT3-3110): over a slow line an arrow at somebody who crosses the view meets them where the shooter's screen
// showed them, not where they have run to since. The simulator flies the first part of its way at once, past the places the
// enemy stood at (mwmp/lagrewind.hpp flyThroughPicture). The rule is compiled with the host c++ and shot with here; the
// wiring in worldimp.cpp is read. The bow, the arrow's model and the real bodies need the game.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(MWMP, 'meleelag.hpp')); // not lagrewind.hpp: without it this must fail, not skip
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "lagrewind.hpp"
#include <cstdio>
static int failed = 0, checks = 0;
#define CHECK(x) do { ++checks; if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
using namespace MWMP;
constexpr float G = 62.7f, FAST = 1500.f, T0 = 10.f;
static int walls = 0;
// Somebody runs east at 'v', 'far' u north of the shooter. The shooter's picture is 'age' s old, and they lead it rightly: on
// their screen the arrow is in the middle of the body. 'said': the line the simulator was told. Does the arrow hit there?
static bool shoot(float v, float far, float age, float said, bool mended, float wallAt = 1e9f, float beside = 0.f)
{
    const auto x = [&](double t) { return v * static_cast<float>(t - T0); };
    Trail trail;
    for (int i = 0; i <= 200; ++i)
        trail.add(i / 20.0, x(i / 20.0), far, 0.f);
    const float f = far / FAST;
    Shot shot{ 0, 0, 100.f, (x(T0 - age + f) + beside) / f, FAST, (60.f - 100.f) / f + G * f / 2 };
    const auto wall = [&](const Shot& a, const Shot& b) { return b.y > wallAt ? (wallAt - a.y) / (b.y - a.y) : 2.f; };
    std::vector<ShotBody> bodies{ { &trail, { 0, x(T0), far, 0.f }, 29.f, 130.f } };
    if (mended)
    {
        if (flyThroughPicture(shot, T0, said, G, bodies, wall) == 0)
            return true;
        if (shot.y >= wallAt)
            ++walls;
    }
    // From here on as ever: the body where it is.
    for (int i = 0; i < 300; ++i)
    {
        const float dt = 1.f / 60.f;
        Shot n = shot;
        n.vz -= G * dt; n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt;
        if (n.y > wallAt)
            return false;
        const Spot p{ 0, x(T0 + i * dt), far, 0 }, q{ 0, x(T0 + (i + 1) * dt), far, 0 };
        if (meetsBody(shot, n, p, q, 29.f, 130.f) <= 1.f)
            return true;
        shot = n;
    }
    return false;
}
int main()
{
    for (const float far : { 200.f, 500.f, 900.f, 1500.f, 2500.f }) // struck within the picture's time, and after it
    {
        CHECK(!shoot(300.f, far, 0.62f, 0.5f, false)); // the finding: 500 ms there and back
        CHECK(shoot(300.f, far, 0.62f, 0.5f, true));
        CHECK(shoot(-150.f, far, 0.62f, 0.5f, true));
        CHECK(shoot(300.f, far, 0.37f, 0.25f, true));
        // Whoever stands still is hit as before, and missed as before.
        CHECK(shoot(0.f, far, 0.62f, 0.5f, false) && shoot(0.f, far, 0.62f, 0.5f, true));
        CHECK(!shoot(0.f, far, 0.62f, 0.5f, true, 1e9f, 60.f));
        // What misses on the screen misses.
        CHECK(!shoot(300.f, far, 0.62f, 0.5f, true, 1e9f, 60.f) && !shoot(300.f, far, 0.62f, 0.5f, true, 1e9f, -60.f));
        // A line that claims seconds has the most there is: aiming a second and more behind somebody hits nothing.
        CHECK(!shoot(300.f, far, 1.5f, 1.4f, true));
        // A good line: nothing is touched.
        CHECK(shoot(300.f, far, 0.04f, 0.04f, true) == shoot(300.f, far, 0.04f, 0.04f, false));
    }
    // Somebody so fast that the picture is more than 256 u behind: held at 256, not left out.
    CHECK(shoot(500.f, 100.f, 0.62f, 0.5f, true) && shoot(-500.f, 100.f, 0.62f, 0.5f, true));
    // A wall stops it, near or far, and it is left in front of it for the ordinary flight to strike.
    CHECK(!shoot(300.f, 500.f, 0.62f, 0.5f, true, 300.f) && !shoot(300.f, 2500.f, 0.62f, 0.5f, true, 1200.f));
    CHECK(walls == 0);
    CHECK(shoot(300.f, 500.f, 0.62f, 0.5f, true, 540.f)); // who stands before a wall is not saved by it
    Shot s{ 1, 2, 3, 0, FAST, 0 };
    CHECK(flyThroughPicture(s, T0, 0.05f, G, {}, [](const Shot&, const Shot&) { return 2.f; }) == -1 && s.y == 2 && s.vz == 0);
    // It is ahead by the picture's age and no more.
    CHECK(flyThroughPicture(s, T0, 9.f, G, {}, [](const Shot&, const Shot&) { return 2.f; }) == -1);
    CHECK(s.y - 2 <= FAST * (LagRewind::kLineMost + LagRewind::kPicture) + 1 && s.y > 1000);
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 1926: an arrow led rightly on the shooter\'s screen meets who crosses their view, over a slow line', cxxOpts, () => {
  const dir = tmpDir('arrowpicture-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++20', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 1926: the simulator uses it for a player\'s own shot, and not with an opponent near', srcOpts, () => {
  const w = readFileSync(join(APP, 'mwworld', 'worldimp.cpp'), 'utf8');
  const from = w.indexOf('void World::launchProjectile(');
  const fn = w.slice(from, w.indexOf('void World::launchMagicBolt(', from));
  srcMatch(fn, /MWMP::lineOfAvatar\(actor\.getCellRef\(\)\.getRefNum\(\)\)/);
  srcMatch(fn, /\|\| MWMechanics::strikePassesBy\(actor, target\)\)\s*continue;/, 'a friend in the way is flown past');
  assert.ok(fn.indexOf('duel = duel || MWMP::isAvatar(body);') > fn.indexOf('strikePassesBy'), 'who is left and is a player may be hurt');
  srcMatch(fn, /if \(!duel\)\s*\{/);
  srcMatch(fn, /CollisionType_World \| MWPhysics::CollisionType_HeightMap \| MWPhysics::CollisionType_Door/);
  srcMatch(fn, /mProjectileManager->launchProjectile\(actor, projectile, from, way, bow, speed, attackStrength\);/);
  // The gravity it falls with is the flight's own.
  srcMatch(readFileSync(join(APP, 'mwworld', 'projectilemanager.cpp'), 'utf8'), /Constants::GravityConst \* Constants::UnitsPerMeter \* 0\.1f/);
  srcMatch(fn, /Constants::GravityConst \* Constants::UnitsPerMeter \* 0\.1f/);
});
