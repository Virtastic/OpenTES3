// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 pass 333: people and creatures the server moves make their idle gestures again (idle2 to idle9: a
// stretch, a look round, the dancers of Suran). On a client every one is a copy with its AI off, the wander
// package that starts a gesture never ran, and no message names one. mwmp/puppetgesture.hpp is the rule, compiled
// here with the host c++; the wiring checks pin that the engine asks it, and that a gesture sends and moves nothing.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(OMW, 'mwmp');
const ACTORS = join(OMW, 'mwmechanics', 'actors.cpp');
const CHAR = join(OMW, 'mwmechanics', 'character.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(ACTORS) ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "puppetgesture.hpp"
#include "puppetgait.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using S = MWMP::GestureState;
template <class T> static bool with(T S::*m, T v) { S s; s.*m = v; return MWMP::mayGesture(s); }
int main()
{
    CHECK(MWMP::mayGesture(S{})); // stands about, awake, nothing in hand
    // Each of these alone keeps a gesture from starting, and ends one.
    CHECK(!with(&S::mConscious, false));
    CHECK(!with(&S::mParalyzed, true));
    CHECK(!with(&S::mFighting, true));
    CHECK(!with(&S::mWanders, false));
    CHECK(!with(&S::mTalking, true));
    CHECK(!with(&S::mGreeting, true));
    CHECK(!with(&S::mSneaking, true));
    CHECK(!with(&S::mHidden, true));
    CHECK(!with(&S::mOwnsBody, false));

    // Not between two poses of a walk: 0.2 s of standing, again and again, never rolls.
    float stood = 0.f;
    int rolls = 0;
    for (int i = 0; i < 600; ++i)
        rolls += MWMP::gestureDue(stood, i % 15 != 0, 1.f / 60.f); // a step every 0.25 s
    CHECK(rolls == 0);
    // Somebody who stands rolls about 3 times a second, whatever the frame rate, never once a frame.
    for (float fps : { 20.f, 60.f, 144.f })
    {
        stood = 0.f;
        rolls = 0;
        for (int i = 0; i < int(fps * 10.f); ++i)
            rolls += MWMP::gestureDue(stood, true, 1.f / fps);
        CHECK(rolls >= 28 && rolls <= 34);
    }
    // A creature's copy that is told to stand stands: five creatures' gestures would carry it off (the ice wall's
    // by 2152 units). 1 = the commanded vector, which is zero; 0 would be the animation's own travel.
    CHECK(MWMP::puppetGaitScale(true, false, true, true, false, false, 0.f, 1.f, 1.f) == 1.f);
    std::printf("checks=%d failed=%d\\n", checks, failed);
    return failed != 0;
}
`;

test('when a copy makes a gesture, and what ends it (the rule, on the host)', opts, () => {
  const dir = tmpDir('puppetgesture-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', `-I${MWMP}`, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
    assert.match(run.stdout, /checks=\d\d failed=0/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the engine asks the rule for every copy but a player\'s, before the greeting', srcOpts, () => {
  const src = readFileSync(ACTORS, 'utf8');
  srcMatch(src, /updatePuppetGesture\(actor, actorDuration\);[\s\S]{0,400}?getAiSequence\(\)\.execute|updatePuppetGesture\(actor, actorDuration\);[\s\S]{0,900}?updateGreetingState/);
  const at = src.indexOf('void Actors::updatePuppetGesture('), body = src.slice(at, src.indexOf('\n    }\n', at));
  assert.ok(at > 0);
  srcMatch(body, /!enabled \|\| !MWMP::isPuppet\(ref\) \|\| MWMP::isPlayerPuppet\(ref\)/); // nobody in single player, nor on the peer
  srcMatch(body, /mWebIdleGestures/);
  for (const f of ['mOwnsBody', 'mConscious', 'mParalyzed', 'mFighting', 'mWanders', 'mTalking', 'mGreeting', 'mSneaking', 'mHidden'])
    srcMatch(body, new RegExp(`state\\.${f} = `));
  srcMatch(body, /MWMP::puppetAiState\(ref, package, target\)/); // the peer's word: a follower, a fight
  srcMatch(body, /if \(may\)\s*return;\s*ctrl\.clearAnimQueue\(\);/); // ended at once, a script's animation kept
  assert.doesNotMatch(body, /getMovementSettings|moveObject|rotateObject|queueMovement|clearAnimQueue\(true\)/, 'a gesture is a look: it moves nobody');
});

test('what Lua plays (a cast, a blow) and what a script orders end a gesture', srcOpts, () => {
  const src = readFileSync(CHAR, 'utf8'), at = src.indexOf('bool CharacterController::standsFree('), body = src.slice(at, src.indexOf('\n    }\n', at));
  assert.ok(at > 0);
  for (const s of ['mMovementState', 'mHitState', 'mJumpState', 'mUpperBodyState', 'mScripted', 'BoneGroup_LowerBody', 'BoneGroup_Torso']) assert.ok(body.includes(s), s);
});
