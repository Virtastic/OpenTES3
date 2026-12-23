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

// OT3-1063 finding 1970: s2571 saw a dancer of Suran 61 units off her place, and 28 to 41 dances begun in 120 s where 9 fit.
// Her dance goes 63 units to and fro (its root in the retail file, one place a second below). The simulator's body went
// along, the copy walked after it (puppet.lua steers from 24 units off until 4 are left), and each step ended the dance.
const DANCE = `
#include "puppetgesture.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <deque>
struct V { float x = 0.f, y = 0.f; };
static const V sWay[] = { {0,0}, {28,20}, {46,31}, {49,40}, {40,42}, {28,38}, {7,36}, {5,27}, {14,16}, {25,22}, {27,34}, {31,21},
    {37,10}, {37,-5}, {11,-3}, {0,0} };
static constexpr float sLong = 14.33f;
static V at(float t)
{
    if (t >= sLong) return {};
    const int i = int(t);
    const float k = t - i;
    return { sWay[i].x + (sWay[i + 1].x - sWay[i].x) * k, sWay[i].y + (sWay[i + 1].y - sWay[i].y) * k };
}
// Two minutes of the simulator's body and the copy that follows its stream 0.2 s later.
static void play(bool online, int& begun, float& far)
{
    MWMP::IdleBody b;
    b.mOnline = online;
    b.mIdles = true;
    const bool stands = MWMP::bodyStandsInIdle(b);
    const float dt = 1.f / 60.f;
    std::deque<V> stream(12);
    V copy;
    float simulator = 0.f, dance = -1.f, stood = 0.f;
    bool walks = false;
    begun = 0;
    far = 0.f;
    for (int f = 0; f < 7200; ++f)
    {
        simulator = simulator >= sLong ? 0.f : simulator + dt;
        stream.push_back(stands ? V{} : at(simulator));
        const V to = stream.front();
        stream.pop_front();
        const float dx = to.x - copy.x, dy = to.y - copy.y, gap = std::hypot(dx, dy);
        walks = gap > (walks ? 4.f : 24.f);
        if (walks)
        {
            dance = -1.f;
            stood = 0.f;
            const float step = std::min(100.f * dt, gap);
            copy.x += dx / gap * step;
            copy.y += dy / gap * step;
        }
        else if (dance >= 0.f)
        {
            const V was = at(dance), is = at(dance += dt);
            if (!stands) { copy.x += is.x - was.x; copy.y += is.y - was.y; }
            if (dance >= sLong) dance = -1.f;
        }
        else if (MWMP::gestureDue(stood, true, dt)) { dance = 0.f; ++begun; }
        far = std::max(far, std::hypot(copy.x, copy.y));
    }
}
int main()
{
    int begun; float far;
    play(false, begun, far); // the bodies go along, as in the original
    std::printf("along begun=%d far=%.0f\\n", begun, far);
    play(true, begun, far);
    std::printf("stand begun=%d far=%.0f\\n", begun, far);
    using B = MWMP::IdleBody;
    const B dances{ true, true, false, false, 0.f };
    auto with = [&](auto m, auto v) { B b = dances; b.*m = v; return MWMP::bodyStandsInIdle(b); };
    // A player's own body, an avatar, single player; a walk; a blow; a wolf's idle, which ends 36 units on.
    const bool ok = MWMP::bodyStandsInIdle(dances) && !with(&B::mOnline, false) && !with(&B::mIdles, false)
        && !with(&B::mMoves, true) && !with(&B::mReacts, true) && !with(&B::mTravel, 35.7f);
    // The picture: a bear's idle stands 63 units off 0 and must not show it; the dancer's way shows; a walk's never.
    const bool picture = MWMP::rootInPicture(63.f, 63.f, true, true) == 0.f && MWMP::rootInPicture(65.f, 2.f, true, true) == 63.f
        && MWMP::rootInPicture(65.f, 2.f, true, false) == 0.f && MWMP::rootInPicture(80.f, 0.f, false, true) == 80.f;
    std::printf("rule=%d\\n", ok && picture);
}
`;

test('1970: a dance that goes to and fro is danced to its end, and nobody leaves their place', opts, () => {
  const dir = tmpDir('puppetdance-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DANCE);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', `-I${MWMP}`, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const out = spawnSync(join(dir, 'd'), { encoding: 'utf8' }).stdout;
    const along = /along begun=(\d+) far=(\d+)/.exec(out)!, stand = /stand begun=(\d+) far=(\d+)/.exec(out)!;
    assert.ok(Number(along[1]) > 15 && Number(along[2]) > 40, `the model does not show the fault: ${out}`);
    assert.ok(Number(stand[1]) <= 9 && Number(stand[2]) === 0, out);
    assert.match(out, /rule=1/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('1970: the engine asks it for the simulator\'s own people and for copies, and shows the way in a copy\'s picture', srcOpts, () => {
  const src = readFileSync(CHAR, 'utf8'), from = (s: string) => { const at = src.indexOf(s); assert.ok(at > 0, s); return src.slice(at, src.indexOf('\n    }\n', at)); };
  const body = from('bool CharacterController::idleKeepsBody(');
  srcMatch(body, /mPtr != getPlayer\(\) && !MWMP::isAvatar\(ref\)\s*&& !MWMP::isPlayerPuppet\(ref\)\s*&& \(MWMP::isPuppet\(ref\) \? Settings::game\(\)\.mWebIdleGestures\.get\(\) : MWMP::idleStandsOnPeer\(\)\)/);
  srcMatch(body, /isScriptedAnimPlaying\(\)\)\s*return false;/); // PlayGroup and what Lua plays: as before
  srcMatch(body, /getRootTravel\(legs\)/);
  srcMatch(src, /if \(cls\.isNpc\(\)\)\s*mAnimation->showRootTravel\(standsInIdle && MWMP::isPuppet\(/);
  srcMatch(src, /movement = movementFromAnimation;[\s\S]{0,400}?if \(standsInIdle\)\s*\{\s*movement\.x\(\) = 0\.f;\s*movement\.y\(\) = 0\.f;/);
  // The speeds of walks and runs are measured with the accumulation: showing the way must not change that.
  const anim = readFileSync(join(OMW, 'mwrender', 'animation.cpp'), 'utf8'), at = anim.indexOf('void Animation::showRootTravel(');
  assert.ok(at > 0);
  assert.doesNotMatch(anim.slice(at, anim.indexOf('\n    }\n', at)), /mAccumulate\s*=|setAccumulation/);
});
