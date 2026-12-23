// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host simulation of findings 1232, 1233 and 1755, run by server/test/doorway1232.test.ts: the engine's own avoidance and
// ObstacleCheck (crowd_stub.hpp) and the rule the physics asks (mwmp/bodypass.hpp). A doorway one body wide, people
// standing in it, an NPC that has to get through and a player who wants out.
#include "crowd_stub.hpp"

#include <string>

#include "mwmp/bodypass.hpp"

constexpr float R = 29, WALL = 20; // a body's half width; half the thickness of the wall

struct Room
{
    float door = 100; // the opening
    bool rule = true; // findings 1232, 1233
    std::vector<std::unique_ptr<Body>> all;
    std::vector<MWMP::BodySide> side;
    MWMechanics::Actors actors;
    MWWorld::CellStore cell;
    bool inWall(float x, float y) const { return std::abs(y) < WALL + R && std::abs(x) > door / 2 - R; }
    Body& add(float x, float y, MWMP::BodySide s)
    {
        all.push_back(std::make_unique<Body>());
        Body& b = *all.back();
        b.at().pos[0] = x;
        b.at().pos[1] = y;
        b.ref.mMaxSpeed = b.ref.mSpeed = 100;
        side.push_back(s);
        actors.mActors.push_back({ MWWorld::Ptr{ &b.ref, &cell } });
        return b;
    }
    void move(std::size_t i, float dt)
    {
        Body& b = *all[i];
        const osg::Vec3f step = osg::Quat(b.at().rot[2], -osg::Z_AXIS) * b.move.asVec3() * (b.ref.mMaxSpeed * dt);
        const auto free = [&](float x, float y) {
            if (inWall(x, y))
                return false;
            for (std::size_t o = 0; o < all.size(); ++o)
            {
                const auto gap = [&](float px, float py) {
                    return std::hypot(px - all[o]->at().pos[0], py - all[o]->at().pos[1]);
                };
                if (o == i || (rule && MWMP::walksPast(side[i], side[o], false)) || (side[i].mPlayer && side[o].mPlayer))
                    continue;
                if (gap(x, y) < 2 * R && gap(x, y) < gap(b.at().pos[0], b.at().pos[1]))
                    return false;
            }
            return true;
        };
        float* p = b.at().pos;
        if (free(p[0] + step.x(), p[1]))
            p[0] += step.x();
        if (free(p[0], p[1] + step.y()))
            p[1] += step.y();
        if (inWall(p[0], p[1]))
            std::abort();
    }
};

// Seconds until the walker is through (0: not in three minutes). `track`: where it was.
static float walk(bool rule, int people, bool companions, unsigned seed, MWMechanics::AiPackageTypeId type, float door,
    std::vector<float>* track = nullptr)
{
    std::mt19937 rng(seed);
    std::uniform_real_distribution<float> u(0, 1);
    auto& env = MWBase::Environment::get();
    env.mWorld.mRays.mBoxes = { { -4000, 4000, -4000, 4000, -40, 0, "" } };
    sAvatars.clear(), sCompanions.clear(), sHeldUp.clear();
    Room room;
    room.rule = rule;
    room.door = door;
    Body& npc = room.add((u(rng) - 0.5f) * 200, -300 - 100 * u(rng), {});
    npc.ref.mMaxSpeed = npc.ref.mSpeed = 60 + 100 * u(rng);
    auto package = std::make_unique<MWMechanics::AiPackage>();
    package->mType = type;
    const osg::Vec3f to = package->mTo = { 0, 400, 0 };
    npc.stats.mAi.mPackages.push_back(std::move(package));
    for (int i = 0; i < people; ++i)
    {
        const bool friendly = companions && i % 2;
        // the first in the doorway, the others in front of it, behind it and in it
        float x, y;
        do
        {
            x = (u(rng) - 0.5f) * (i ? 260.f : door);
            y = (u(rng) - 0.5f) * (i ? 300.f : 40.f);
        } while (room.inWall(x, y));
        Body& b = room.add(x, y, { !friendly, friendly, false });
        (friendly ? sCompanions : sAvatars).push_back(&b.ref.mRef);
    }
    MWMechanics::ObstacleCheck check;
    const MWWorld::Ptr actor = room.actors.mActors.front().mPtr;
    float held = 0, replan = 0;
    bool through = false; // the plan: the doorway, then its place
    for (float t = 0; t < 180;)
    {
        const float dt = env.mFrame = 1.f / 15 - u(rng) * 0.04f;
        t += dt;
        const osg::Vec3f at = npc.at().asVec3();
        const osg::Vec3f door1{ 0, -WALL - R - 10, 0 }, door2{ 0, WALL + R + 10, 0 };
        if (at.y() > door2.y() - 5)
            through = true;
        const osg::Vec3f next = through ? to : (at - door1).length() < 20 || at.y() > door1.y() ? door2 : door1;
        if ((to - at).length() < 150)
            return t;
        for (auto& b : room.all)
            b->move = {};
        replan -= dt;
        npc.at().rot[2] = std::atan2(next.x() - at.x(), next.y() - at.y());
        if (replan <= 0)
        {
            npc.move.mPosition[1] = 1;
            check.update(actor, next, dt, 15, {});
            // AiPackage::pathTo
            const bool fights = type == MWMechanics::AiPackageTypeId::Combat;
            held = rule && check.isHeldUp() && !fights ? 1.f : held - dt;
            if (check.takeSteppedAside())
                npc.move = {}, replan = 0.25f;
            else if (check.isEvading())
                check.takeEvasiveAction(actor, npc.move);
        }
        room.side[0].mHeldUp = held > 0;
        sHeldUp.clear();
        if (held > 0)
            sHeldUp.push_back(&npc.ref.mRef);
        room.actors.predictAndAvoidCollisions(dt);
        room.move(0, dt);
        if (track)
            track->insert(track->end(), { npc.at().pos[0], npc.at().pos[1] });
    }
    return 0;
}

// Finding 1755: seconds until a guard stands within an arrest's reach (AiPursue: 100 units) of a wanted player with
// `friends` pressed round them in the open (0: not in two minutes).
static float arrest(bool rule, int friends, unsigned seed)
{
    std::mt19937 rng(seed);
    std::uniform_real_distribution<float> u(0, 1);
    auto& env = MWBase::Environment::get();
    env.mWorld.mRays.mBoxes = { { -4000, 4000, -4000, 4000, -40, 0, "" } };
    sAvatars.clear(), sCompanions.clear(), sHeldUp.clear();
    Room room;
    room.rule = rule;
    room.door = 8000; // no wall
    Body& guard = room.add((u(rng) - 0.5f) * 200, -500 - 100 * u(rng), {});
    guard.ref.mMaxSpeed = guard.ref.mSpeed = 150 + 100 * u(rng);
    auto package = std::make_unique<MWMechanics::AiPackage>();
    package->mType = MWMechanics::AiPackageTypeId::Pursue;
    const osg::Vec3f to = package->mTo = { 0, 0, 0 };
    guard.stats.mAi.mPackages.push_back(std::move(package));
    for (int i = -1; i < friends; ++i) // -1: the wanted player; then 6 in the first ring, 12 in the next, 18
    {
        const int ring = i < 0 ? 0 : i < 6 ? 1 : i < 18 ? 2 : 3;
        const int of = ring == 3 ? friends - 18 : 6 * ring, nth = ring == 1 ? i : ring == 2 ? i - 6 : i - 18;
        const float turn = ring ? static_cast<float>(2 * osg::PI) * (nth + 0.3f * u(rng)) / of : 0, away = 2 * R * ring;
        Body& b = room.add(std::cos(turn) * away, std::sin(turn) * away, { true, false, false });
        sAvatars.push_back(&b.ref.mRef);
    }
    MWMechanics::ObstacleCheck check;
    const MWWorld::Ptr actor = room.actors.mActors.front().mPtr;
    float held = 0, replan = 0;
    for (float t = 0; t < 120;)
    {
        const float dt = env.mFrame = 1.f / 15 - u(rng) * 0.04f;
        t += dt;
        const osg::Vec3f at = guard.at().asVec3();
        if ((to - at).length() <= 100)
            return t;
        for (auto& b : room.all)
            b->move = {};
        replan -= dt;
        guard.at().rot[2] = std::atan2(to.x() - at.x(), to.y() - at.y());
        if (replan <= 0)
        {
            guard.move.mPosition[1] = 1;
            check.update(actor, to, dt, 15, {});
            held = rule && check.isHeldUp() ? 1.f : held - dt;
            if (check.takeSteppedAside())
                guard.move = {}, replan = 0.25f;
            else if (check.isEvading())
                check.takeEvasiveAction(actor, guard.move);
        }
        room.side[0].mHeldUp = held > 0;
        sHeldUp.clear();
        if (held > 0)
            sHeldUp.push_back(&guard.ref.mRef);
        room.actors.predictAndAvoidCollisions(dt);
        room.move(0, dt);
    }
    return 0;
}

// A player walks at a stranger's companion who stands in the doorway, turning a little left and right.
static bool getsOut(bool rule, unsigned seed)
{
    std::mt19937 rng(seed);
    std::uniform_real_distribution<float> u(0, 1);
    sAvatars.clear(), sCompanions.clear(), sHeldUp.clear();
    Room room;
    room.rule = rule;
    Body& me = room.add(0, -200, { true, false, false });
    Body& them = room.add((u(rng) - 0.5f) * 40, (u(rng) - 0.5f) * 40, { false, true, false });
    sAvatars.push_back(&me.ref.mRef);
    sCompanions.push_back(&them.ref.mRef);
    auto package = std::make_unique<MWMechanics::AiPackage>();
    package->mType = MWMechanics::AiPackageTypeId::Follow;
    them.stats.mAi.mPackages.push_back(std::move(package));
    them.at().rot[2] = static_cast<float>(osg::PI);
    for (float t = 0; t < 30; t += 1.f / 30)
    {
        MWBase::Environment::get().mFrame = 1.f / 30;
        me.move = {}, them.move = {};
        me.move.mPosition[1] = 1;
        me.at().rot[2] = std::atan2(-me.at().pos[0] + (u(rng) - 0.5f) * 80, 200 - me.at().pos[1]);
        room.actors.predictAndAvoidCollisions(1.f / 30);
        room.move(0, 1.f / 30);
        room.move(1, 1.f / 30);
        if (me.at().pos[1] > 90)
            return true;
    }
    return false;
}

int main()
{
    using Type = MWMechanics::AiPackageTypeId;
    for (const auto& [name, people, companions] : { std::tuple{ "one player in the doorway", 1, false },
             { "ten players", 10, false }, { "twenty, every second one a companion", 20, true } })
    {
        int through[2]{};
        float longest = 0;
        for (unsigned seed = 0; seed < 300; ++seed)
            for (const bool rule : { false, true })
            {
                const float t = walk(rule, people, companions, seed, Type::Travel, 100);
                through[rule] += t > 0;
                if (rule)
                    longest = std::max(longest, t);
            }
        std::printf("%s: the NPC gets through before %d, now %d of 300\n", name, through[0], through[1]);
        std::fprintf(stderr, "%s: longest %.0f s\n", name, longest);
    }
    std::string arrests;
    for (const int friends : { 0, 3, 6, 18, 30 })
    {
        int reached[2]{};
        float longest = 0;
        for (unsigned seed = 0; seed < 300; ++seed)
            for (const bool rule : { false, true })
            {
                const float t = arrest(rule, friends, seed);
                reached[rule] += t > 0;
                if (rule)
                    longest = std::max(longest, t);
            }
        arrests += std::to_string(friends) + " friends round a wanted player: the guard reaches them before "
            + std::to_string(reached[0]) + ", now " + std::to_string(reached[1]) + " of 300\n";
        std::fprintf(stderr, "%d friends: longest %.0f s\n", friends, longest);
    }
    int fights = 0, out[2]{}, differ = 0;
    for (unsigned seed = 0; seed < 300; ++seed)
    {
        fights += walk(true, 1, false, seed, Type::Combat, 100) > 0;
        for (const bool rule : { false, true })
            out[rule] += getsOut(rule, seed);
        std::vector<float> a, b;
        walk(false, 1, false, seed, Type::Travel, 400, &a);
        walk(true, 1, false, seed, Type::Travel, 400, &b);
        differ += a != b;
    }
    std::printf("an enemy in a fight walks through a player in the doorway: %d of 300\n", fights);
    std::printf("a player gets past a stranger's companion in the doorway before %d, now %d of 300\n", out[0], out[1]);
    std::printf("a gate with room beside the player: walks that differ: %d of 300\n", differ);
    std::printf("%s", arrests.c_str());
}
