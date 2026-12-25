// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host simulation of finding 523, run by server/test/blockedwalk.test.ts: mwmechanics/obstacle.cpp ITSELF (compiled
// against obstacle_stub.hpp) and the same file as it was before (obstacle_before523.hpp), side by side, driven the
// way AiPackage::pathTo drives them. A body 58 u wide that slides along what it meets walks among boxes.
#include "obstacle_before523.hpp"

#include "mwmechanics/obstacle.hpp"
#include "mwmechanics/movement.hpp"
#include "mwmp/blockedwalk.hpp"

#include <cstdio>
#include <cstring>
#include <functional>
#include <random>

using osg::Vec3f;
constexpr MWWorld::MovementDirectionFlags allWays = 15;

struct Level
{
    std::vector<Box> boxes; // floors, walls, crates, lava
    std::function<std::vector<Vec3f>(const Vec3f&)> plan; // what the path finder answers from a point
    bool wet = false;
    float water = 0;
};

struct Walk
{
    char end = 's'; // a: arrived, s: still there when time is up, f: fell, w: deep water, l: lava
    float secs = 0;
    int evasions = 0;
    float farthest = 0; // from where it began
    std::vector<float> track;
};

template <bool Now>
Walk walk(const Level& level, float speed, float seconds, unsigned seed, bool turnAtOnce = false,
    const std::function<bool(const Vec3f&, const Vec3f&)>& leash = {}, bool keepTrack = false)
{
    auto& env = MWBase::Environment::get();
    auto& world = env.mWorld;
    world.mRays.mBoxes = level.boxes;
    MWWorld::CellStore cell;
    cell.mCell.mWet = level.wet;
    cell.mWater = level.water;
    MWWorld::LiveCellRefBase body;
    body.mSpeed = body.mMaxSpeed = speed;
    const MWWorld::Ptr actor{ &body, &cell };
    std::conditional_t<Now, MWMechanics::ObstacleCheck, Before::ObstacleCheck> check;
    std::mt19937 rng(seed);
    std::uniform_real_distribution<float> frame(1.f / 45, 1.f / 15);
    auto& p = body.mData.mPosition;
    std::vector<Vec3f> path = level.plan(p.asVec3());
    Walk w;
    bool was = false;
    const float r = 29;
    const auto blocked = [&](float x, float y) {
        for (const Box& b : level.boxes)
            if (x > b.x0 - r && x < b.x1 + r && y > b.y0 - r && y < b.y1 + r && b.z1 > p.pos[2] + 34
                && b.z0 < p.pos[2] + 128)
                return true;
        return false;
    };
    float replan = 0;
    for (float t = 0; t < seconds;)
    {
        const float dt = env.mFrame = frame(rng);
        t += dt;
        w.secs = t;
        MWMechanics::Movement move;
        const Vec3f at = p.asVec3();
        while (!path.empty() && (path.front() - at).length() < 2 * speed * dt + 35)
        {
            path.erase(path.begin());
            if (path.empty())
            {
                w.end = 'a';
                return w;
            }
        }
        if (path.empty() && (replan -= dt) <= 0)
            path = level.plan(at);
        if (!path.empty())
        {
            const Vec3f to = path.front() - at;
            float turn = std::remainder(std::atan2(to.x(), to.y()) - p.rot[2], 2 * static_cast<float>(osg::PI));
            if (!turnAtOnce)
                turn = std::clamp(turn, -6 * dt, 6 * dt);
            p.rot[2] += turn;
            move.mPosition[1] = 1;
            if constexpr (Now)
                check.update(actor, path.front(), dt, allWays,
                    [&](const Vec3f& there) { return !leash || leash(at, there); });
            else
                check.update(actor, path.front(), dt, allWays);
            if constexpr (Now)
                if (check.takeSteppedAside())
                {
                    path.clear();
                    move.mPosition[1] = 0;
                    replan = 0.25f;
                }
            if (check.isEvading())
            {
                w.evasions += !was;
                if constexpr (Now)
                    check.takeEvasiveAction(actor, move);
                else
                    check.takeEvasiveAction(move);
            }
            was = check.isEvading();
        }
        Vec3f go(move.mPosition[0], move.mPosition[1], 0);
        go.normalize();
        go = osg::Quat(p.rot[2], -osg::Z_AXIS) * go * (speed * dt);
        if (!blocked(p.pos[0] + go.x(), p.pos[1]))
            p.pos[0] += go.x();
        if (!blocked(p.pos[0], p.pos[1] + go.y()))
            p.pos[1] += go.y();
        w.farthest = std::max(w.farthest, std::hypot(p.pos[0], p.pos[1]));
        const auto under = world.mRays.castRay({ p.pos[0], p.pos[1], p.pos[2] + 34 }, { p.pos[0], p.pos[1], -1e6f }, { actor }, {}, 3);
        if (under.mHit && level.wet && level.water - under.mHitPos.z() > 64)
            w.end = 'w';
        else if (!under.mHit || p.pos[2] - under.mHitPos.z() > 40)
            w.end = 'f';
        else if (under.mHitObject.getBase()->mScript == "lava")
            w.end = 'l';
        if (w.end != 's')
            return w;
        p.pos[2] = under.mHitPos.z();
        if (keepTrack)
            w.track.insert(w.track.end(), { p.pos[0], p.pos[1], p.pos[2], p.rot[2] });
    }
    return w;
}

const char* say(char end)
{
    return end == 'a' ? "arrives" : end == 's' ? "stuck" : end == 'f' ? "falls" : end == 'w' ? "in deep water" : "in the lava";
}

Level straight(std::vector<Box> boxes, float north = 700)
{
    return { std::move(boxes), [=](const Vec3f&) { return std::vector<Vec3f>{ { 0, north, 0 } }; } };
}

int main()
{
    const Box ground{ -4000, 4000, -4000, 4000, -50, 0, {} };
    const auto both = [](const char* what, const Level& l) {
        std::printf("%s: before %s, now %s\n", what, say(walk<false>(l, 100, 120, 1).end), say(walk<true>(l, 100, 120, 1).end));
    };
    // --- one obstacle at a time
    both("crate, a wall on its left", straight({ ground, { -60, 40, 150, 220, 0, 100, {} }, { -200, -60, -300, 900, 0, 300, {} } }));
    both("crate, a wall on its right", straight({ ground, { -40, 60, 150, 220, 0, 100, {} }, { 60, 200, -300, 900, 0, 300, {} } }));
    both("person in the middle of a bridge", straight({ { -110, 110, -300, 900, -20, 0, {} }, { -29, 29, 150, 208, 0, 128, {} } }));
    both("the same on a bridge with a hand of room", straight({ { -70, 70, -300, 900, -20, 0, {} }, { -29, 29, 150, 208, 0, 128, {} } }));
    {
        // a walkway round a corner: north, then east. Behind its inner corner is nothing.
        Level corner{ { { -90, 90, -300, 690, -20, 0, {} }, { -90, 900, 510, 690, -20, 0, {} }, { -29, 40, 300, 358, 0, 128, {} } },
            [](const Vec3f& at) {
                return at.y() < 500 ? std::vector<Vec3f>{ { 0, 600, 0 }, { 800, 600, 0 } } : std::vector<Vec3f>{ { 800, 600, 0 } };
            } };
        both("person on a walkway with a corner", corner);
    }

    // --- 4000 streets: a walker's road between two sides (a wall, a drop, the sea, lava) with one to three things in it
    std::mt19937 rng(523);
    const auto roll = [&](float a, float b) { return std::uniform_real_distribution<float>(a, b)(rng); };
    int before[128]{}, now[128]{}, worse = 0;
    for (int n = 0; n < 4000; ++n)
    {
        const float left = -roll(45, 260), right = roll(45, 260);
        std::vector<Box> boxes{ { left, right, -300, 1000, -20, 0, {} } };
        Level l;
        for (const bool west : { true, false })
        {
            const float x0 = west ? left - 2000 : right, x1 = west ? left : right + 2000;
            switch (static_cast<int>(roll(0, 4)))
            {
                case 0: boxes.push_back({ x0, x1, -300, 1000, 0, 300, {} }); break;
                case 1: break; // nothing below
                case 2: boxes.push_back({ x0, x1, -300, 1000, -500, -300, {} }), l.wet = true, l.water = -20; break;
                case 3: boxes.push_back({ x0, x1, -300, 1000, -60, -8, "lava" }); break;
            }
        }
        const int things = static_cast<int>(roll(1, 4));
        for (int i = 0; i < things; ++i)
        {
            const float x = roll(-60, 60), y = roll(100, 600), a = roll(15, 60), b = roll(15, 60);
            boxes.push_back({ x - a, x + a, y - b, y + b, 0, roll(40, 200), {} });
        }
        const bool wet = l.wet;
        const float water = l.water;
        l = straight(boxes);
        l.wet = wet;
        l.water = water;
        const float speed = roll(40, 400);
        const char b = walk<false>(l, speed, 120, n).end, a = walk<true>(l, speed, 120, n).end;
        ++before[static_cast<int>(b)];
        ++now[static_cast<int>(a)];
        worse += b == 'a' && a != 'a';
    }
    for (const auto& [name, c] : { std::pair{ "before", before }, std::pair{ "now", now } })
        std::fprintf(stderr, "%s: arrives %d, stuck %d, falls %d, deep water %d, lava %d\n", name, c[int('a')], c[int('s')],
            c[int('f')], c[int('w')], c[int('l')]);
    std::fprintf(stderr, "arrived before and not now: %d\n", worse);
    std::printf("streets, now: over an edge %d, into deep water %d, into lava %d\n", now[int('f')], now[int('w')], now[int('l')]);
    // Finding 1231: 236 with steps of one second. Of what is left 141 have no gap a body fits through at all.
    std::printf("streets: stuck now less than 200 times: %s\n", now[int('s')] < 200 && before[int('s')] > 400 ? "yes" : "no");

    // --- nobody in the way: every frame the same, whatever the road, the speed and the frame rate. Every second road
    // has posts beside it, which some walks brush past and some get stuck on (those are not counted here).
    long frames = 0;
    int differ = 0, open = 0, posts = 0;
    for (int n = 0; n < 4000; ++n)
    {
        std::vector<Vec3f> points;
        std::vector<Box> boxes{ { -4000, 4000, -4000, 5000, -50, 0, {} } };
        float x = 0, y = 0;
        for (int i = 0; i < 8; ++i)
        {
            const float x0 = x, y0 = y, f = roll(0.2f, 0.8f);
            points.push_back({ x += roll(-250, 250), y += roll(120, 400), 0 });
            const float px = x0 + (x - x0) * f + roll(-90, 90), py = y0 + (y - y0) * f, a = roll(5, 30);
            if (n % 2)
                boxes.push_back({ px - a, px + a, py - a, py + a, 0, 200, {} });
        }
        const Level l{ boxes, [points](const Vec3f&) { return points; } };
        const float speed = roll(20, 500);
        const Walk b = walk<false>(l, speed, 60, n, false, {}, true), a = walk<true>(l, speed, 60, n, false, {}, true);
        if (b.evasions != 0)
            continue;
        ++(n % 2 ? posts : open);
        frames += static_cast<long>(b.track.size() / 4);
        differ += b.track != a.track || b.end != a.end;
    }
    std::fprintf(stderr, "not blocked: %d open roads, %d with posts, %ld frames\n", open, posts, frames);
    std::printf("not blocked, %s: walks that differ in any frame: %d\n",
        open == 2000 && posts > 200 && frames > 500000 ? "2000 open roads and over 200 with posts, over 500000 frames" : "too few", differ);

    // --- a wanderer that belongs to a spot
    {
        const Level l = straight({ ground, { -300, 300, 100, 160, 0, 200, {} } });
        const auto leash = [](const Vec3f& from, const Vec3f& to) { return MWMP::staysNearHome(from.length(), to.length(), 0); };
        const float now = walk<true>(l, 100, 60, 1, false, leash).farthest;
        std::printf("a shopkeeper pushed against a wall is never further from the counter than %d u: %s\n", 170, now <= 170 ? "yes" : "no");
        std::fprintf(stderr, "farthest %f\n", now);
    }

    // --- of two doors within reach, the one in the way. Without a wish: the first of the list, as before
    {
        MWWorld::CellStore cell;
        cell.mDoors.resize(2);
        auto it = cell.mDoors.begin();
        auto& beside = *it++;
        auto& ahead = *it;
        beside.mData.mPosition = { { 90, 100, 0 }, {} };
        ahead.mData.mPosition = { { 0, 120, 0 }, {} };
        beside.mRef.mPosition = beside.mData.mPosition;
        ahead.mRef.mPosition = ahead.mData.mPosition;
        MWWorld::LiveCellRefBase body;
        const MWWorld::Ptr actor{ &body, &cell };
        const auto name = [&](const MWWorld::Ptr& d) { return d.isEmpty() ? "none" : d.getBase() == &ahead ? "ahead" : "beside"; };
        std::printf("doors: before %s, now %s, asked for the one ahead %s\n", name(Before::getNearbyDoor(actor, 192)),
            name(MWMechanics::getNearbyDoor(actor, 192)),
            name(MWMechanics::getNearbyDoor(actor, 192, [&](const MWWorld::Ptr& d) { return d.getBase() == &ahead; })));
    }

    // --- the rule: each way in turn, those not allowed left out
    std::size_t at = 6;
    std::printf("in turn:");
    for (int i = 0; i < 8; ++i)
        std::printf(" %zu", at = MWMP::nextEvadeDirection(at, 7, [](std::size_t) { return true; }));
    std::printf("\nnone: %zu\n", MWMP::nextEvadeDirection(3, 7, [](std::size_t) { return false; }));
}
