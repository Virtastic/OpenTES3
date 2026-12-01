// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1071: host test of the stable per-object light cut (openmw/components/sceneutil/lightcut.hpp).
// Built and run by server/test/lightcut.test.ts with the host g++ (no OSG, no engine build):
//   g++ -std=c++20 -I openmw wasm-build/lightcut-hosttest/test.cpp && ./a.out
// Each check prints one line; the exit code is the number of failures.

#include <components/sceneutil/lightcut.hpp>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <random>
#include <set>
#include <vector>

using SceneUtil::LightCut::Bound;
using SceneUtil::LightCut::Light;

static int failures = 0;
#define CHECK(cond, ...)                                                                                              \
    do                                                                                                                 \
    {                                                                                                                  \
        const bool ok_ = (cond);                                                                                       \
        std::printf("%s ", ok_ ? "ok  " : "FAIL");                                                                     \
        std::printf(__VA_ARGS__);                                                                                      \
        std::printf("\n");                                                                                             \
        if (!ok_)                                                                                                      \
            ++failures;                                                                                                \
    } while (0)

static std::set<int> winners(const Bound& b, const std::vector<Light>& lights, std::size_t max,
    const std::vector<int>& held = {})
{
    std::vector<std::size_t> out;
    SceneUtil::LightCut::select(b, lights, max, held, out);
    std::set<int> ids;
    for (auto i : out)
        ids.insert(lights[i].id);
    return ids;
}

// The cut the engine had before OT3-1071 (lightmanager.cpp, upstream OpenMW): radius / distance^2 to
// the bound's CENTRE, std::sort, resize.
static std::set<int> oldWinners(const Bound& b, std::vector<Light> lights, std::size_t max)
{
    if (lights.size() > max)
    {
        std::sort(lights.begin(), lights.end(), [&](const Light& l, const Light& r) {
            const auto d2 = [&](const Light& x) {
                return (x.x - b.x) * (x.x - b.x) + (x.y - b.y) * (x.y - b.y) + (x.z - b.z) * (x.z - b.z);
            };
            return l.reach * d2(r) > r.reach * d2(l);
        });
        lights.resize(max);
    }
    std::set<int> ids;
    for (const auto& l : lights)
        ids.insert(l.id);
    return ids;
}

static bool inside(const Bound& b, const Light& l)
{
    const float dx = l.x - b.x, dy = l.y - b.y, dz = l.z - b.z;
    return std::sqrt(dx * dx + dy * dy + dz * dz) <= b.radius;
}

static bool reaches(const Bound& b, const Light& l)
{
    const float dx = l.x - b.x, dy = l.y - b.y, dz = l.z - b.z;
    return std::sqrt(dx * dx + dy * dy + dz * dz) < b.radius + l.reach;
}

// How many lamps that light a spot inside the child (their centre is in the child) win in the
// whole-cell chunk and LOSE once the quadtree splits it: each is a lamp pool that vanishes as the
// player walks up to it (and comes back as the chunk merges).
template <class Cut>
static int lostOnSplit(const Bound& parent, const Bound& child, const std::vector<Light>& all, Cut cut)
{
    std::vector<Light> childCands;
    for (const auto& l : all)
        if (reaches(child, l))
            childCands.push_back(l);
    const auto p = cut(parent, all);
    const auto c = cut(child, childCands);
    int lost = 0;
    for (const auto& l : childCands)
        if (inside(child, l) && p.count(l.id) && !c.count(l.id))
            ++lost;
    return lost;
}

int main()
{
    constexpr std::size_t kMax = 32; // [Shaders] max lights on the web (9058ab79)
    const float cell = 8192.f;

    // A whole-cell terrain chunk (centre at the origin, half-diagonal radius) and the quarter the
    // quadtree splits off when the player comes near (its corner at the parent's centre).
    const Bound parent{ 0.f, 0.f, 0.f, cell * 0.70710678f };
    const Bound child{ cell / 4, cell / 4, 0.f, cell / 2 * 0.70710678f };

    // A town quarter: ten lamps along the street at the child's inner corner, thirty in the middle of
    // the child, thirty in the opposite quarter. Reaches like retail lamps x 1.75 (300-700 units).
    std::vector<Light> town;
    int id = 1;
    std::mt19937 rng(1071);
    std::uniform_real_distribution<float> jitter(-150.f, 150.f);
    std::uniform_real_distribution<float> reach(300.f, 700.f);
    for (int i = 0; i < 10; ++i)
        town.push_back({ 300.f + 40.f * i, 300.f + jitter(rng) + 150.f, 50.f, reach(rng), id++ });
    for (int i = 0; i < 30; ++i)
        town.push_back({ cell / 4 + jitter(rng) * 4, cell / 4 + jitter(rng) * 4, 50.f, reach(rng), id++ });
    for (int i = 0; i < 30; ++i)
        town.push_back({ -cell / 4 + jitter(rng) * 4, -cell / 4 + jitter(rng) * 4, 50.f, reach(rng), id++ });

    const auto newCut = [&](const Bound& b, const std::vector<Light>& l) { return winners(b, l, kMax); };
    const auto oldCut = [&](const Bound& b, const std::vector<Light>& l) { return oldWinners(b, l, kMax); };

    const int oldLost = lostOnSplit(parent, child, town, oldCut);
    const int newLost = lostOnSplit(parent, child, town, newCut);
    CHECK(oldLost > 0, "the old centre-distance cut loses %d lamps of the street when the chunk splits (the pop)",
        oldLost);
    CHECK(newLost == 0, "the stable cut keeps every lamp that lit the street in the whole-cell chunk: %d lost",
        newLost);

    // The same over many random towns and splits (each quarter of the parent).
    int towns = 0, newLostTotal = 0, oldLostTotal = 0;
    for (int seed = 0; seed < 200; ++seed)
    {
        std::mt19937 r(seed);
        std::uniform_real_distribution<float> pos(-cell / 2, cell / 2);
        std::uniform_int_distribution<int> count(40, 90);
        std::vector<Light> lights;
        const int n = count(r);
        for (int i = 0; i < n; ++i)
            lights.push_back({ pos(r), pos(r), 50.f, reach(r), i + 1 });
        for (int q = 0; q < 4; ++q)
        {
            const Bound c{ (q & 1 ? 1 : -1) * cell / 4, (q & 2 ? 1 : -1) * cell / 4, 0.f, cell / 2 * 0.70710678f };
            newLostTotal += lostOnSplit(parent, c, lights, newCut);
            oldLostTotal += lostOnSplit(parent, c, lights, oldCut);
            ++towns;
        }
    }
    CHECK(newLostTotal == 0, "%d random splits: the stable cut never drops a lamp inside the child (%d lost)", towns,
        newLostTotal);
    CHECK(oldLostTotal > 0, "%d random splits: the old cut dropped %d", towns, oldLostTotal);

    // The order the lights arrive in does not matter (the manager's list follows the update order).
    {
        auto shuffled = town;
        std::shuffle(shuffled.begin(), shuffled.end(), std::mt19937(7));
        CHECK(winners(parent, town, kMax) == winners(parent, shuffled, kMax),
            "the winners do not depend on the candidates' order");
        std::vector<std::size_t> out;
        SceneUtil::LightCut::select(parent, shuffled, kMax, {}, out);
        bool ascending = out.size() == kMax;
        for (std::size_t i = 1; i < out.size(); ++i)
            ascending = ascending && shuffled[out[i - 1]].id < shuffled[out[i]].id;
        CHECK(ascending, "the list comes out ordered by light id (one set of lamps = one cached StateSet)");
    }

    // Under the cap nothing is cut, and the held list is irrelevant.
    {
        std::vector<Light> few(town.begin(), town.begin() + 20);
        CHECK(winners(child, few, kMax).size() == 20 && winners(child, few, kMax, { 1, 2, 3 }).size() == 20,
            "20 lamps under a cap of 32: all of them light the object");
    }

    // Gap: 0 inside, the fraction of the reach outside.
    {
        const Bound b{ 0, 0, 0, 100 };
        CHECK(SceneUtil::LightCut::gap(b, { 50, 0, 0, 400, 1 }) == 0.f, "a lamp inside the bound has gap 0");
        CHECK(std::fabs(SceneUtil::LightCut::gap(b, { 300, 0, 0, 400, 1 }) - 0.5f) < 1e-6f,
            "a lamp 200 units outside with reach 400 has gap 0.5");
    }

    // Hysteresis. Two lamps outside a small object at nearly the same gap, one slot: the view
    // moves a hair every frame (the float rounding of the view-space bounds), and without holding
    // the winner flips; held, it never does.
    {
        const Bound b{ 0, 0, 0, 100 };
        std::uniform_real_distribution<float> hair(-0.5f, 0.5f);
        std::mt19937 r(3);
        int flipsFree = 0, flipsHeld = 0;
        std::vector<int> held;
        int lastFree = -1, lastHeld = -1;
        for (int frame = 0; frame < 200; ++frame)
        {
            std::vector<Light> pair{ { 300 + hair(r), 0, 0, 400, 10 }, { -300 + hair(r), 0, 0, 400, 11 } };
            const int free = *winners(b, pair, 1).begin();
            const int kept = *winners(b, pair, 1, held).begin();
            held = { kept };
            if (lastFree != -1 && free != lastFree)
                ++flipsFree;
            if (lastHeld != -1 && kept != lastHeld)
                ++flipsHeld;
            lastFree = free;
            lastHeld = kept;
        }
        CHECK(flipsFree > 0, "unheld, two near-equal lamps swap %d times in 200 frames", flipsFree);
        CHECK(flipsHeld == 0, "held, they never swap (%d)", flipsHeld);

        // A clearly better newcomer still takes the slot: the hold is a margin, not a lock.
        std::vector<Light> walkIn{ { 300, 0, 0, 400, 10 }, { 0, 0, 0, 400, 11 } };
        CHECK(*winners(b, walkIn, 1, { 10 }).begin() == 11,
            "a lamp inside the object (gap 0) evicts a held lamp at gap 0.5");
        // A newcomer 10% better does not.
        std::vector<Light> close{ { 300, 0, 0, 400, 10 }, { 280, 0, 0, 400, 11 } };
        CHECK(*winners(b, close, 1, { 10 }).begin() == 10 && *winners(b, close, 1).begin() == 11,
            "a newcomer only 10%% nearer does not evict the held lamp (it would win unheld)");
    }

    std::printf("%d failure(s)\n", failures);
    return failures;
}
