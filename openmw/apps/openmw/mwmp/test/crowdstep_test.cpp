// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host simulation of finding 528, run by server/test/crowdstep.test.ts: Actors::predictAndAvoidCollisions ITSELF and
// mwmechanics/obstacle.cpp (crowd_stub.hpp). Players walk up and down a bridge on which somebody stands or walks.
// `sBefore` answers "yes" for the ground, as the code did.
#include "crowd_stub.hpp"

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
    sAvatars = { &player.ref.mRef };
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
