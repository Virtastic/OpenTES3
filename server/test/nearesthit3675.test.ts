// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3675: A SHOT STRIKES THE NEAREST THING OF A STEP. Bullet tells of the bodies in the way in no order of distance;
// after the first it only tells of nearer ones. The shot took the first and dropped the rest, so somebody within one
// step behind a wall, a door, the water or another person could be struck through it, and the shooter's page, a
// friend's page and the sim peer could each strike another one.
// The engine's own projectileconvexcallback.cpp is compiled here with the host c++ against small stand-ins for Bullet
// and the shot, and every case is told in every order. The real sweep is not run here: that Bullet tells only of nearer
// bodies, and stops at a distance of 0, is read from btCollisionWorld.cpp and played by `sweep` below.
// Not covered, for it is not mended: of two bodies that BOTH touch the shot where it starts, the first one told is struck.
// Skips when openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const PHYSICS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwphysics');
const CXX = process.env.CXX || 'c++';
const src = existsSync(join(PHYSICS, 'projectileconvexcallback.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

const BULLET = `
#pragma once
using btScalar = float;
struct btVector3 { float x = -1, y = 0, z = 0; };
struct btBroadphaseProxy { void* m_clientObject; int m_collisionFilterGroup; int m_collisionFilterMask; };
struct btCollisionObject
{
    btBroadphaseProxy mProxy{};
    void* mUser = nullptr;
    btCollisionObject() = default;
    btCollisionObject(const btCollisionObject&) = delete;
    const btBroadphaseProxy* getBroadphaseHandle() const { return &mProxy; }
    btBroadphaseProxy* getBroadphaseHandle() { return &mProxy; }
    void* getUserPointer() const { return mUser; }
};
struct btCollisionWorld
{
    struct LocalConvexResult
    {
        const btCollisionObject* m_hitCollisionObject;
        btVector3 m_hitNormalLocal, m_hitPointLocal;
        btScalar m_hitFraction;
    };
    struct ConvexResultCallback
    {
        btScalar m_closestHitFraction = 1.f;
        int m_collisionFilterGroup = 1;
        int m_collisionFilterMask = -1;
        virtual ~ConvexResultCallback() = default;
        virtual bool needsCollision(btBroadphaseProxy* proxy) const
        {
            return (proxy->m_collisionFilterGroup & m_collisionFilterMask) != 0
                && (m_collisionFilterGroup & proxy->m_collisionFilterMask) != 0;
        }
        virtual btScalar addSingleResult(LocalConvexResult& result, bool normalInWorldSpace) = 0;
    };
    struct ClosestConvexResultCallback : ConvexResultCallback
    {
        ClosestConvexResultCallback(const btVector3&, const btVector3&) {}
        btVector3 m_hitNormalWorld, m_hitPointWorld;
        const btCollisionObject* m_hitCollisionObject = nullptr;
        btScalar addSingleResult(LocalConvexResult& result, bool) override
        {
            m_closestHitFraction = result.m_hitFraction;
            m_hitCollisionObject = result.m_hitCollisionObject;
            m_hitNormalWorld = result.m_hitNormalLocal;
            m_hitPointWorld = result.m_hitPointLocal;
            return result.m_hitFraction;
        }
    };
};
`;

const SHOT = `
#pragma once
#include "bullet_stub.h"
#include <vector>
namespace MWPhysics
{
    // projectile.cpp: the first hit() counts, whoever calls it.
    struct Projectile
    {
        bool mActive = true, mHitWater = false;
        const btCollisionObject* mHitTarget = nullptr;
        const btCollisionObject* mCaster = nullptr;
        float mAt = -1;
        std::vector<const btCollisionObject*> mPassed;
        void hit(const btCollisionObject* target, btVector3 pos, btVector3)
        {
            if (!mActive)
                return;
            mActive = false;
            mHitTarget = target;
            mAt = pos.x;
        }
        bool isActive() const { return mActive; }
        void setHitWater() { mHitWater = true; }
        const btCollisionObject* getCasterCollisionObject() const { return mCaster; }
        bool isValidTarget(const btCollisionObject* target) const
        {
            if (target == mCaster)
                return false;
            for (const btCollisionObject* passed : mPassed)
                if (passed == target)
                    return false;
            return true;
        }
    };
}
`;

const FILTER = `
#pragma once
#include "bullet_stub.h"
namespace MWPhysics
{
    inline bool unroomedQueryMeets(const btCollisionObject*) { return true; }
    inline bool phasesCollide(const btCollisionObject*, const btBroadphaseProxy*) { return true; }
}
`;

const DRIVER = `
#include "collisiontype.hpp"
#include "projectile.hpp"
#include "projectileconvexcallback.hpp"
#include <algorithm>
#include <cstdio>
#include <functional>
#include <numeric>
#include <vector>
using namespace MWPhysics;
static int failed = 0;

// So that the code from before the mend compiles as well, and fails for what it does.
template <class C> auto settle(C& callback, int) -> decltype(callback.settle()) { callback.settle(); }
template <class C> void settle(C&, long) {}

struct World
{
    btCollisionObject shooter, me, wall, enemy, friendly, water, dead, other;
    Projectile shot, otherShot;
    World()
    {
        const auto is = [](btCollisionObject& body, int group, int mask = -1) { body.mProxy = { &body, group, mask }; };
        is(shooter, CollisionType_Actor);
        is(me, CollisionType_Projectile);
        is(wall, CollisionType_World);
        is(enemy, CollisionType_Actor);
        is(friendly, CollisionType_Actor);
        is(water, CollisionType_Water);
        is(dead, CollisionType_Actor, CollisionType_World | CollisionType_HeightMap); // actor.cpp getCollisionMask
        is(other, CollisionType_Projectile);
        me.mUser = &shot;
        other.mUser = &otherShot;
        shot.mCaster = &shooter;
        otherShot.mCaster = &enemy;
        shot.mPassed = { &friendly };
    }
};
struct Met { btCollisionObject World::*body; float at; };

// btCollisionWorld.cpp: whoever the masks let through and is nearer than the nearest so far; nothing more after 0.
static void sweep(World& w, const std::vector<Met>& told, bool struckMeanwhile)
{
    ProjectileConvexCallback callback(&w.shooter, &w.me, {}, {}, w.shot);
    callback.m_collisionFilterMask = CollisionType_AnyPhysical;
    callback.m_collisionFilterGroup = CollisionType_Projectile;
    for (const Met& met : told)
    {
        if (callback.m_closestHitFraction == 0.f)
            break;
        btCollisionObject& body = w.*met.body;
        if (!callback.needsCollision(body.getBroadphaseHandle()) || !(met.at < callback.m_closestHitFraction))
            continue;
        btCollisionWorld::LocalConvexResult result{ &body, {}, { met.at, 0, 0 }, met.at };
        callback.addSingleResult(result, true);
    }
    if (struckMeanwhile)
        w.shot.hit(&w.other, { .1f, 0, 0 }, {});
    settle(callback, 0);
}

static void each(const char* what, const std::vector<Met>& there, const std::function<bool(const World&)>& right,
    bool otherHasStruck = false, bool struckMeanwhile = false)
{
    std::vector<int> order(there.size());
    std::iota(order.begin(), order.end(), 0);
    do
    {
        World w;
        w.otherShot.mActive = !otherHasStruck;
        std::vector<Met> told;
        for (int i : order)
            told.push_back(there[i]);
        sweep(w, told, struckMeanwhile);
        if (right(w))
            continue;
        ++failed;
        std::printf("WRONG: %s, told in the order", what);
        for (int i : order)
            std::printf(" %d", i);
        std::printf("\\n");
    } while (std::next_permutation(order.begin(), order.end()));
}

int main()
{
    const auto strikes = [](btCollisionObject World::*body, float at) {
        return [=](const World& w) { return !w.shot.mActive && w.shot.mHitTarget == &(w.*body) && w.shot.mAt == at; };
    };
    each("nobody in the way", {}, [](const World& w) { return w.shot.mActive && !w.shot.mHitTarget; });
    each("an enemy behind a wall", { { &World::enemy, .8f }, { &World::wall, .3f } }, strikes(&World::wall, .3f));
    each("an enemy before a wall", { { &World::enemy, .3f }, { &World::wall, .8f } }, strikes(&World::enemy, .3f));
    each("under water", { { &World::enemy, .9f }, { &World::wall, .95f }, { &World::water, .2f } },
        [&](const World& w) { return strikes(&World::water, .2f)(w) && w.shot.mHitWater; });
    each("over water", { { &World::enemy, .2f }, { &World::water, .9f } },
        [&](const World& w) { return strikes(&World::enemy, .2f)(w) && !w.shot.mHitWater; });
    each("the shooter's own body, a friend who is passed by, a dead one",
        { { &World::shooter, 0.f }, { &World::friendly, .1f }, { &World::dead, .2f }, { &World::enemy, .5f },
            { &World::wall, .7f } },
        strikes(&World::enemy, .5f));
    each("a shot that starts inside a wall", { { &World::enemy, .4f }, { &World::wall, 0.f } }, strikes(&World::wall, 0.f));
    each("another shot behind a wall flies on", { { &World::other, .6f }, { &World::wall, .3f } },
        [&](const World& w) { return strikes(&World::wall, .3f)(w) && w.otherShot.mActive; });
    each("two shots meet before a wall", { { &World::other, .3f }, { &World::wall, .6f } },
        [&](const World& w) {
            return strikes(&World::other, .3f)(w) && !w.otherShot.mActive && w.otherShot.mHitTarget == &w.me;
        });
    each("a friend's shot that has struck this enemy already is no shield", { { &World::other, .3f }, { &World::enemy, .4f } },
        strikes(&World::enemy, .4f), true);
    each("struck by another shot during the sweep: nothing else is struck, no ring on the water",
        { { &World::water, .5f }, { &World::enemy, .7f } },
        [&](const World& w) { return strikes(&World::other, .1f)(w) && !w.shot.mHitWater; }, false, true);
    std::printf("%d wrong\\n", failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-3675: of what lies in one step of a shot the nearest is struck, in whatever order it is told (host c++)', host, () => {
  const dir = tmpDir('nearesthit-');
  try {
    for (const f of ['projectileconvexcallback.cpp', 'projectileconvexcallback.hpp', 'collisiontype.hpp']) copyFileSync(join(PHYSICS, f), join(dir, f));
    writeFileSync(join(dir, 'bullet_stub.h'), BULLET);
    writeFileSync(join(dir, 'projectile.hpp'), SHOT);
    writeFileSync(join(dir, 'phasefilter.hpp'), FILTER);
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    for (const f of ['btCollisionWorld.h', 'btCollisionObject.h']) {
      const at = join(dir, 'BulletCollision', 'CollisionDispatch', f);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, '#include "bullet_stub.h"\n');
    }
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++20', '-I', dir, join(dir, 'main.cpp'), join(dir, 'projectileconvexcallback.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 4000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, (run.stdout + run.stderr).slice(0, 4000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-3675: the step settles the shot once, after the sweep, and stops it at that point', src, () => {
  const solver = readFileSync(join(PHYSICS, 'movementsolver.cpp'), 'utf8');
  const fn = solver.slice(solver.indexOf('void MovementSolver::move(ProjectileFrameData'));
  srcMatch(fn, /convexSweepTest\([^;]*resultCallback\);\s*resultCallback\.settle\(\);[\s\S]{0,400}?projectile\.mPosition = [^;]*m_hitCollisionObject != nullptr \? resultCallback\.m_hitPointWorld : btTo\);/);
  const cb = readFileSync(join(PHYSICS, 'projectileconvexcallback.cpp'), 'utf8');
  srcNoMatch(cb.slice(cb.indexOf('::addSingleResult('), cb.indexOf('::settle()')), /(?:\.|->)hit\(|setHitWater/, 'nothing is struck while Bullet still tells');
});

test('OT3-3675: a dead body that has come to rest is met by no shot', src, () => {
  // actor.cpp: without its outer body (World::enableActorCollision off at the END of the fall, not at death: a falling body still takes shots) an actor's mask has no shots in it.
  srcMatch(readFileSync(join(PHYSICS, 'actor.cpp'), 'utf8'),
    /int collisionMask = CollisionType_World \| CollisionType_HeightMap;\s*if \(mExternalCollisionMode\)\s*collisionMask \|= [^;]*CollisionType_Projectile/);
});
