// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1082: a creature's copy on a client tracks the peer's body while it moves. s171 failed on
// a3dfd333 with "the client's kwama forager strays from the peer's while moving: lag-tolerant gap
// p90 95 u (> 64)", and every failing s171 run had a kwama forager; scribs and mudcrabs tracked
// within 14 u. The forager's gait is the reason (Morrowind.bsa xkwama forager.kf, root bone): its
// walk stands still for 0.93 s of a 1.47 s cycle and then scoots 21 u (14.7 u/s), its run is a
// leap of 152 u with a still quarter-cycle each side (142.5 u/s). The copy played that gait at its
// own phase, on root motion, so it stood while the peer's forager leapt, and puppet.lua steered it
// against the formula speed (5 + 0.05 x 295 = 19.75 u/s), 9.7 times under what a run covers.
// mwmp/puppetgait.hpp is the rule, compiled here with the host c++; the wiring checks pin that
// character.cpp moves a creature puppet by it, the binding hands the same scale to Lua, and
// puppet.lua steers against it.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'puppetgait.hpp');
const CHAR = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'character.cpp');
const BIND = join(MWMP, 'luabindings.cpp');
const PUPPET = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'puppet.lua');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(CHAR) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(CHAR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "puppetgait.hpp"
#include <cmath>
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
static bool near(float a, float b) { return std::fabs(a - b) < 0.01f; }
int main()
{
    // The root bones' loop velocities (Morrowind.bsa): kwama forager walk 14.7, run 142.5; scrib
    // 42.8 / 75.0; mudcrab 94.3 / 182.5.
    const float kwamaWalk = 14.7f, kwamaRun = 142.5f;
    // A kwama forager's run covers 9.7 x its formula speed; its walk 1 x; a scrib's run 1.75 x.
    CHECK(near(MWMP::creatureGaitScale(false, kwamaWalk, kwamaRun), 9.694f));
    CHECK(MWMP::creatureGaitScale(false, kwamaWalk, kwamaWalk) == 1.f);
    CHECK(near(MWMP::creatureGaitScale(false, 42.8f, 75.f), 1.752f));
    // A flier's animation is scaled to its own velocity; unknown velocities scale nothing.
    CHECK(MWMP::creatureGaitScale(true, kwamaWalk, kwamaRun) == 1.f);
    CHECK(MWMP::creatureGaitScale(false, 0.f, kwamaRun) == 1.f);
    CHECK(MWMP::creatureGaitScale(false, kwamaWalk, 0.f) == 1.f);

    // A running kwama forager's copy (run animation, scaled by the walk's velocity): the commanded
    // vector x 9.7, the run's average -- the same as creatureGaitScale hands puppet.lua.
    const float run = MWMP::puppetGaitScale(true, true, true, true, false, false, kwamaRun, kwamaWalk, 1.f);
    CHECK(near(run, MWMP::creatureGaitScale(false, kwamaWalk, kwamaRun)));
    // Walking: 1 x (the walk's own velocity over itself).
    CHECK(MWMP::puppetGaitScale(true, true, true, true, false, false, kwamaWalk, kwamaWalk, 1.f) == 1.f);
    // An animation character.cpp could not play fast enough already made up in the actor's scale.
    CHECK(near(MWMP::puppetGaitScale(true, true, true, true, false, false, kwamaRun, kwamaWalk, 2.f), run / 2.f));
    // No animation for the commanded direction (no walkback on a forager): no movement state, and the
    // commanded vector is the movement.
    CHECK(MWMP::puppetGaitScale(true, false, false, false, false, false, 0.f, 1.f, 1.f) == 1.f);
    // Root motion stays: not a creature puppet (an NPC, a player's copy, anything on the peer), a
    // flinch, a death or a knockdown, a jump, an unscaled fallback (a swimmer), no velocity.
    CHECK(MWMP::puppetGaitScale(false, true, true, true, false, false, kwamaRun, kwamaWalk, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(false, false, false, false, false, false, 0.f, 1.f, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(true, true, true, true, true, false, kwamaRun, kwamaWalk, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(true, false, false, false, true, false, 0.f, 1.f, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(true, true, true, true, false, true, kwamaRun, kwamaWalk, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(true, true, false, true, false, false, kwamaRun, 1.f, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(true, true, true, false, false, false, kwamaRun, kwamaWalk, 1.f) == 0.f);
    CHECK(MWMP::puppetGaitScale(true, true, true, true, false, false, 0.f, kwamaWalk, 1.f) == 0.f);

    // THE GAP, modelled (s171's trace): the peer's forager leaps 152 u toward the player from a
    // standstill; the copy, steered at the stream's speed, is driven for 1 s at 60 fps.
    // Root motion (the old way): the run's still quarter-cycle, then the leap -- at this client's phase,
    // which is a quarter-cycle behind the peer's, so the copy covers nothing for 0.27 s.
    // The gait's average: from the first frame. The lag of the old way is past s171's 64 u bar.
    {
        const float peerSpeed = 152.f / 0.8f; // the leap, at the peer's 1.34 x playback
        float oldGap = 0.f, newGap = 0.f, oldPos = 0.f, newPos = 0.f, peer = 0.f;
        for (int f = 1; f <= 60; ++f)
        {
            const float dt = 1.f / 60.f, t = f * dt;
            peer = std::fmin(152.f, peer + peerSpeed * dt);
            // old: still for the run's intro (0.267 s at 1x, /1.34 played), then the leap's speed
            oldPos = t < 0.267f / 1.34f + 0.27f ? oldPos : std::fmin(152.f, oldPos + peerSpeed * dt);
            // new: the commanded speed (the stream's) x the gait's scale over the formula top
            const float formulaTop = 19.75f, top = formulaTop * MWMP::creatureGaitScale(false, kwamaWalk, kwamaRun);
            const float frac = std::fmin(1.25f, peerSpeed / top);
            newPos = std::fmin(152.f, newPos + frac * formulaTop * run * dt);
            oldGap = std::fmax(oldGap, peer - oldPos);
            newGap = std::fmax(newGap, peer - newPos);
        }
        CHECK(oldGap > 64.f);
        CHECK(newGap < 8.f);
    }
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1082: a creature copy moves at its gait\'s average, and steers against the same top speed', opts, () => {
  assert.ok(existsSync(HDR), 'mwmp/puppetgait.hpp: the rule a creature copy moves by');
  const dir = tmpDir('puppetgait-');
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

test('OT3-1082: character.cpp moves a creature puppet by the gait rule before its root motion', srcOpts, () => {
  const src = readFileSync(CHAR, 'utf8');
  srcMatch(src, /#include "\.\.\/mwmp\/puppetgait\.hpp"/);
  const at = src.indexOf('= mAnimation->runAnimation(');
  assert.ok(at > 0);
  const block = src.slice(at, src.indexOf('if (isMovementAnimationControlled())', at));
  srcMatch(block, /mPtr\.getType\(\) == ESM::Creature::sRecordId\s*&& MWMP::isPuppet\(/, 'creatures, and puppets only');
  srcMatch(block, /MWMP::puppetGaitScale\(/);
  srcMatch(block, /mAnimation->getVelocity\(mCurrentMovement\), mMovementAnimSpeed, animScaleComp\)/);
  srcMatch(block, /movement\.x\(\) \*= gaitScale;\s*movement\.y\(\) \*= gaitScale;/);
  srcMatch(block, /else if \(mPtr\.getClass\(\)\.isActor\(\) && !isScriptedAnimPlaying\(\)\)/, 'the root motion is the other branch');
  // The capped-playback compensation is recorded, so the gait's average does not take it twice.
  srcMatch(src, /animScaleComp = std::max\(1\.f, speedMult \/ maxSpeedMult\);\s*scale \*= animScaleComp;/);
});

test('OT3-1082: mp.gaitSpeedScale hands Lua the same scale, and puppet.lua steers a creature against it', srcOpts, () => {
  const b = readFileSync(BIND, 'utf8');
  const fn = b.slice(b.indexOf('api["gaitSpeedScale"]'), b.indexOf('api["setPlayerPuppet"]'));
  assert.ok(fn.length > 0, 'the binding exists');
  srcMatch(fn, /ESM::Creature::sRecordId/);
  srcMatch(fn, /creatureGaitScale\(\s*flies, anim->getVelocity\("walkforward"\), anim->getVelocity\(run \? "runforward" : "walkforward"\)\)/);
  const p = readFileSync(PUPPET, 'utf8');
  const top = p.slice(p.indexOf('local okT, top = pcall(speedOf, self)'), p.indexOf('local cx, cy = vx, vy'));
  srcMatch(top, /pcall\(mp\.gaitSpeedScale, self, run\)/);
  srcMatch(top, /top = top \* g/);
  srcMatch(top, /if gaitScale\.creature and mp\.gaitSpeedScale/, 'creatures only: an NPC\'s formula is its gait');
  srcMatch(p, /gaitScale\.creature = types\.Creature ~= nil and types\.Creature\.objectIsInstance\(self\)/);
});
