// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host simulation of finding 528, run by server/test/crowdstep.test.ts: Actors::predictAndAvoidCollisions ITSELF (cut out
// of mwmechanics/actors.cpp into actors_avoid.inc) and mwmechanics/obstacle.cpp, against obstacle_stub.hpp. Players walk
// up and down a bridge on which somebody stands or walks. `sBefore` answers "yes" for the ground, as the code did.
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

static MWWorld::LiveCellRefBase* sAvatar = nullptr;
static bool sBefore = false;

namespace MWMP
{
    bool isAvatar(const MWWorld::CellRef* ref) { return sAvatar && ref == &sAvatar->mRef; }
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

enum class Npc
{
    Stands, // a wanderer between two walks
    Follows, // a companion whose leader stands still
    Walks // on its way along the bridge
};

// One NPC, players who walk up and down past it. True: it went over the edge. `track`: where it was, each frame.
static bool falls(Npc kind, float width, unsigned seed, std::vector<float>* track = nullptr)
{
    std::mt19937 rng(seed);
    std::uniform_real_distribution<float> u(0, 1);
    auto& env = MWBase::Environment::get();
    env.mWorld.mRays.mBoxes = { { -width / 2, width / 2, -3000, 3000, -40, 0, "" }, { -5000, 5000, -5000, 5000, -1040, -1000, "" } };
    MWWorld::CellStore cell;
    Body npc, player;
    sAvatar = &player.ref;
    const float room = std::min(width / 2 - 30, 60.f);
    npc.at().pos[0] = (u(rng) * 2 - 1) * room;
    npc.ref.mMaxSpeed = 100 + 60 * u(rng);
    auto package = kind == Npc::Stands ? std::make_unique<MWMechanics::AiWander>() : std::make_unique<MWMechanics::AiPackage>();
    package->mType = kind == Npc::Stands ? MWMechanics::AiPackageTypeId::Wander
        : kind == Npc::Follows ? MWMechanics::AiPackageTypeId::Follow : MWMechanics::AiPackageTypeId::Travel;
    if (kind == Npc::Walks)
        package->mTo = { 0, 2000, 0 };
    npc.stats.mAi.mPackages.push_back(std::move(package));
    MWMechanics::Actors actors;
    actors.mActors = { { MWWorld::Ptr{ &npc.ref, &cell } }, { MWWorld::Ptr{ &player.ref, &cell } } };
    for (int pass = 0; pass < 12; ++pass)
    {
        const float side = pass % 2 ? 1.f : -1.f;
        player.at().pos[0] = std::clamp(npc.at().pos[0] + (u(rng) * 2 - 1) * 40, -room, room);
        player.at().pos[1] = npc.at().pos[1] + side * 500;
        player.at().rot[2] = side > 0 ? static_cast<float>(osg::PI) : 0.f;
        player.ref.mMaxSpeed = 150 + 100 * u(rng);
        if (kind != Npc::Walks)
            npc.at().rot[2] = side > 0 ? 0.f : static_cast<float>(osg::PI); // looks at who comes
        for (float t = 0; t < 5;)
        {
            const float dt = env.mFrame = 1.f / 15 - u(rng) * 0.04f;
            t += dt;
            npc.move = {};
            player.move = {};
            player.move.mPosition[1] = 1;
            if (kind == Npc::Walks)
            {
                npc.move.mPosition[1] = 1;
                npc.at().rot[2] = std::atan2(-npc.at().pos[0], 2000 - npc.at().pos[1]);
            }
            actors.predictAndAvoidCollisions(dt);
            for (Body* b : { &npc, &player })
            {
                const osg::Vec3f step = osg::Quat(b->at().rot[2], -osg::Z_AXIS) * b->move.asVec3() * (b->ref.mMaxSpeed * dt);
                Body& other = b == &npc ? player : npc;
                const auto gap = [&](float x, float y) { return std::hypot(x - other.at().pos[0], y - other.at().pos[1]); };
                const float x = b->at().pos[0] + step.x(), y = b->at().pos[1] + step.y();
                if (gap(x, y) < 58 && gap(x, y) < gap(b->at().pos[0], b->at().pos[1]))
                    continue; // bodies are solid
                b->at().pos[0] = x;
                b->at().pos[1] = y;
            }
            if (track)
                track->insert(track->end(), { npc.at().pos[0], npc.at().pos[1], npc.at().rot[2] });
            if (std::abs(npc.at().pos[0]) > width / 2)
                return true;
        }
    }
    return false;
}

int main()
{
    const std::pair<const char*, Npc> kinds[]
        = { { "stands", Npc::Stands }, { "follows", Npc::Follows }, { "walks", Npc::Walks } };
    for (const auto& [name, kind] : kinds)
        for (const float width : { 160.f, 256.f })
        {
            int fell[2]{};
            for (unsigned seed = 0; seed < 500; ++seed)
                for (const bool before : { true, false })
                {
                    sBefore = before;
                    fell[before] += falls(kind, width, seed);
                }
            std::printf("%s, a bridge %d wide: over the edge before %d, now %d of 500\n", name, static_cast<int>(width), fell[1], fell[0]);
        }
    int differ = 0;
    long numbers = 0;
    for (const auto& [name, kind] : kinds)
        for (unsigned seed = 0; seed < 300; ++seed)
        {
            std::vector<float> a, b;
            sBefore = true;
            falls(kind, 6000, seed, &a);
            sBefore = false;
            falls(kind, 6000, seed, &b);
            differ += a != b;
            numbers += static_cast<long>(a.size());
        }
    std::printf("on open ground, over 500000 frames: %s, ways that differ: %d\n", numbers / 3 > 500000 ? "yes" : "no", differ);
}
