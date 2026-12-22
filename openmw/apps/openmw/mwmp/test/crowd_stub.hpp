// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// What Actors::predictAndAvoidCollisions touches (cut out of mwmechanics/actors.cpp into actors_avoid.inc), beside
// obstacle_stub.hpp: crowdstep_test.cpp (finding 528) and doorway_test.cpp (findings 1232, 1233).
#pragma once
#include "obstacle_stub.hpp"

#include "mwmechanics/movement.hpp"
#include "mwmechanics/obstacle.hpp"

#include <cstdio>
#include <memory>
#include <random>
#include <tuple>

namespace osg
{
    struct Vec2f
    {
        float a = 0, b = 0;
        Vec2f() = default;
        Vec2f(float x, float y) : a(x), b(y) {}
        float& x() { return a; }
        float& y() { return b; }
        float x() const { return a; }
        float y() const { return b; }
        Vec2f operator+(const Vec2f& o) const { return { a + o.a, b + o.b }; }
        Vec2f operator-(const Vec2f& o) const { return { a - o.a, b - o.b }; }
        Vec2f operator*(float f) const { return { a * f, b * f }; }
        Vec2f& operator*=(float f) { return *this = *this * f; }
        float length2() const { return a * a + b * b; }
        float length() const { return std::sqrt(length2()); }
        void normalize()
        {
            if (const float l = length(); l > 0)
                *this *= 1 / l;
        }
    };
}
namespace Misc
{
    inline osg::Vec2f rotateVec2f(osg::Vec2f v, float angle) // components/misc/mathutil.hpp
    {
        const float s = std::sin(angle), c = std::cos(angle);
        return { v.x() * c + v.y() * -s, v.x() * s + v.y() * c };
    }
}
namespace Settings
{
    struct Game
    {
        bool mNPCsGiveWay = true; // the sim peer's
    };
    const Game& game()
    {
        static const Game g;
        return g;
    }
}

static std::vector<const MWWorld::CellRef*> sAvatars, sCompanions, sHeldUp;
static bool sBefore = false; // no ground is looked at

namespace MWMP
{
    inline bool has(const std::vector<const MWWorld::CellRef*>& in, const MWWorld::CellRef* ref)
    {
        return std::find(in.begin(), in.end(), ref) != in.end();
    }
    bool isAvatar(const MWWorld::CellRef* ref) { return has(sAvatars, ref); }
    bool isHeldUp(const MWWorld::CellRef* ref) { return has(sHeldUp, ref); }
    bool isPuppet(const MWWorld::CellRef*) { return false; }
    bool isSimPeer() { return true; }
    bool phasesMeet(const MWWorld::CellRef*, const MWWorld::CellRef*) { return true; }
    bool roomsMeet(const MWWorld::Ptr&, const MWWorld::Ptr&) { return true; }
}

namespace MWMechanics
{
    enum class AiPackageTypeId
    {
        Wander,
        Travel,
        Follow,
        Combat,
        Pursue
    };
    struct AiPackage
    {
        AiPackageTypeId mType = AiPackageTypeId::Wander;
        osg::Vec3f mTo;
        AiPackageTypeId getTypeId() const { return mType; }
        MWWorld::Ptr getTarget() const { return {}; }
    };
    struct AiWander : AiPackage
    {
        bool isStationary() const { return false; }
    };
    struct AiSequence
    {
        std::vector<std::unique_ptr<AiPackage>> mPackages;
        bool isEmpty() const { return mPackages.empty(); }
        const AiPackage& getActivePackage() const { return *mPackages.front(); }
        auto begin() const { return mPackages.begin(); }
    };
    struct CreatureStats
    {
        AiSequence mAi;
        const AiSequence& getAiSequence() const { return mAi; }
        bool isDead() const { return false; }
    };
    MWWorld::Ptr getPlayer() { return {}; }
    bool walksWithPlayer(const MWWorld::Ptr& p) { return MWMP::has(sCompanions, &p.mRef->mRef); }
    int playerSide(const MWWorld::Ptr& p) { return walksWithPlayer(p) ? 1 : 0; }
    bool zTurn(const MWWorld::Ptr& p, float a)
    {
        p.mRef->mData.mPosition.rot[2] = a;
        return true;
    }
    int simFarActorTick() { return 0; }
    float getTimeToDestination(const AiPackage& p, const osg::Vec3f& at, float speed, float, const osg::Vec3f&)
    {
        return (p.mTo - at).length() / speed;
    }
    struct AvoidanceGrid
    {
        void add(const osg::Vec3f&, std::size_t) {}
        void build() {}
        void nearby(const osg::Vec3f&, std::vector<std::size_t>&) const {}
    };
    struct Actor
    {
        MWWorld::Ptr mPtr;
        const MWWorld::Ptr& getPtr() const { return mPtr; }
        bool isInvalid() const { return false; }
        bool isSimAsleep() const { return false; }
    };
    struct Actors
    {
        std::vector<Actor> mActors;
        void predictAndAvoidCollisions(float duration) const;
    };
    static bool groundAllows(const MWWorld::Ptr& actor, const osg::Vec3f& movement)
    {
        return sBefore || isMovementSafe(actor, movement);
    }
#define isMovementSafe groundAllows
#include "actors_avoid.inc"
#undef isMovementSafe
}

struct Body
{
    MWWorld::LiveCellRefBase ref;
    MWMechanics::Movement move;
    MWMechanics::CreatureStats stats;
    Body()
    {
        ref.mMovement = &move;
        ref.mStats = &stats;
    }
    ESM::Position& at() { return ref.mData.mPosition; }
};
