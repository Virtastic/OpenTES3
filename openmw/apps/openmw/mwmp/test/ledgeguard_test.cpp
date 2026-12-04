// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1611 (finding 144): host unit test of the walker's cliff guard (mwmp/ledgeguard.hpp). Built
// and run by server/test/ledgeguard.test.ts:  c++ -std=c++17 -I.. ledgeguard_test.cpp
#include "ledgeguard.hpp"

#include <cmath>
#include <cstdio>
#include <limits>

using namespace MWMP::LedgeGuard;

static int checks = 0, failed = 0;
#define CHECK(c)                                                                                                       \
    do                                                                                                                 \
    {                                                                                                                  \
        ++checks;                                                                                                      \
        if (!(c))                                                                                                      \
        {                                                                                                              \
            ++failed;                                                                                                  \
            std::printf("FAIL line %d: %s\n", __LINE__, #c);                                                           \
        }                                                                                                              \
    } while (0)

static const float NONE = std::numeric_limits<float>::quiet_NaN();
static int rays = 0;

// A ray down from zTop: the highest floor at or below zTop within depth, else NaN.
template <class Floors>
static auto rayOver(Floors floors)
{
    return [floors](float x, float y, float zTop, float depth) -> float {
        ++rays;
        const float z = floors(x, y, zTop);
        if (std::isnan(z) || z > zTop || zTop - z >= depth)
            return NONE;
        return z;
    };
}

int main()
{
    // Akulakhan's Chamber, simplified: a walkway at z -200 from y 2400 to y 3300 (x within 150 of
    // 0), the Heart beyond it over the chasm, and the lava at z -3200 everywhere else.
    auto chamber = rayOver([](float x, float y, float) {
        if (std::fabs(x) <= 150.f && y >= 2400.f && y <= 3300.f)
            return -200.f;
        return -3200.f;
    });
    {
        // LorkhanHeart's PositionCell spot, chasing a player whose avatar stands at the Heart.
        const Point ur{ -40, 2590, -180 }, heart{ 48, 3870, -250 };
        const float f = safeFraction(ur, heart, chamber);
        CHECK(f > 0.f && f < 1.f);
        bool cut = false, none = false;
        const Point p = clampLeg(ur, heart, chamber, cut, none);
        CHECK(cut && !none);
        CHECK(p.y <= 3300.f && p.y > 3150.f); // stops on the walkway, near its end
        CHECK(std::fabs(p.z - -200.f) < 1e-3f); // at the walkway's height
        // Sideways off the walkway: cut too.
        CHECK(safeFraction(Point{ 0, 2800, -200 }, Point{ 900, 2800, -200 }, chamber) < 1.f);
    }
    {
        // Already at the edge: not one step is safe.
        bool cut = false, none = false;
        clampLeg(Point{ 0, 3290, -200 }, Point{ 0, 3870, -250 }, chamber, cut, none);
        CHECK(cut && none);
    }
    {
        // Flat ground, a gentle slope down, stairs (40 u a step), a step up to a higher floor: whole.
        auto flat = rayOver([](float, float, float) { return 0.f; });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 3000, 1000, 0 }, flat) == 1.f);
        auto slope = rayOver([](float x, float, float) { return -0.5f * x; });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 2000, 0, -1000 }, slope) == 1.f);
        auto stairs = rayOver([](float x, float, float) { return -40.f * std::floor(x / 64.f); });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1280, 0, -800 }, stairs) == 1.f);
        auto ledgeUp = rayOver([](float x, float, float) { return x > 500.f ? 120.f : 0.f; });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, 120 }, ledgeUp) == 1.f);
        // A short drop (a 250 u bank) is walked; a deep one (a 1,000 u cliff) is not.
        auto bank = rayOver([](float x, float, float) { return x > 500.f ? -250.f : 0.f; });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, -250 }, bank) == 1.f);
        auto cliff = rayOver([](float x, float, float) { return x > 500.f ? -1000.f : 0.f; });
        const float fc = safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, -1000 }, cliff);
        CHECK(fc > 0.4f && fc <= 0.5f);
        // A hole with no floor at all (nothing under the ray).
        auto hole = rayOver([](float x, float, float) { return x > 300.f && x < 700.f ? NONE : 0.f; });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, 0 }, hole) < 0.31f);
    }
    {
        // Finding 145's leftover: a multi-storey interior. The walker is on the ground floor (z 0);
        // a gallery 150 u overhead covers x 200..600; past x 600 the floor steps down 200 u into a
        // sunken hall. The real drop is 200 u (walkable), but a probe cast from 200 u above the
        // last ground read the gallery as ground and saw a 350 u "cliff" at its edge.
        auto storeys = rayOver([](float x, float, float zTop) {
            if (x > 200.f && x < 600.f && zTop >= 150.f)
                return 150.f;
            return x >= 600.f ? -200.f : 0.f;
        });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, -200 }, storeys) == 1.f);
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, 0 }, storeys) == 1.f);
        // A real cliff past the gallery is still cut.
        auto storeyCliff = rayOver([](float x, float, float zTop) {
            if (x > 200.f && x < 600.f && zTop >= 150.f)
                return 150.f;
            return x >= 600.f ? -1000.f : 0.f;
        });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, -1000 }, storeyCliff) < 0.61f);
        // Climbing stairs up to that gallery from below it is still whole (the probe rises with the leg).
        auto upstairs = rayOver([](float x, float, float zTop) {
            const float g = 30.f * std::floor(x / 64.f);
            return g <= zTop ? g : NONE;
        });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 640, 0, 300 }, upstairs) == 1.f);
    }
    {
        // No floor under the walker itself (falling already, or no collision there): left alone.
        auto none = rayOver([](float, float, float) { return NONE; });
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, 0 }, none) == 1.f);
        // A leg shorter than one step is not sampled.
        auto flat = rayOver([](float, float, float) { return 0.f; });
        rays = 0;
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 30, 0, 0 }, flat) == 1.f);
        CHECK(rays == 0);
        // A very long leg costs at most maxSamples + 1 rays.
        rays = 0;
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 100000, 0, 0 }, flat) == 1.f);
        CHECK(rays <= 65);
    }
    {
        // OT3-1611 observability: the drop depth at the cut, and the stand watch's threshold and rate.
        auto chamber = rayOver([](float x, float y, float) {
            return (std::fabs(x) <= 150.f && y >= 2400.f && y <= 3300.f) ? -200.f : -3200.f;
        });
        float drop = 0.f;
        CHECK(safeFraction(Point{ -40, 2590, -180 }, Point{ 48, 3870, -250 }, chamber, Tunables{}, &drop) < 1.f);
        CHECK(std::fabs(drop - 3000.f) < 1e-3f);
        auto voidOver = rayOver([](float x, float, float) { return x > 300.f ? NONE : 0.f; });
        drop = 0.f;
        CHECK(safeFraction(Point{ 0, 0, 0 }, Point{ 1000, 0, 0 }, voidOver, Tunables{}, &drop) < 1.f);
        CHECK(drop == -1.f);

        StandWatch w;
        const Point edge{ 0, 3290, -200 };
        int lines = 0;
        float firstAt = -1.f;
        float t = 0.f;
        for (int i = 0; i < 20 * 60 * 5; ++i) // five minutes at 20 frames a second, standing still
        {
            t += 0.05f;
            if (w.update(edge, 0.05f))
            {
                ++lines;
                if (firstAt < 0.f)
                    firstAt = t;
            }
        }
        CHECK(firstAt > 20.f && firstAt < 20.5f); // not before 20 s of standing
        CHECK(lines == 5); // at ~20 s, then once a minute: 80, 140, 200, 260
        // Shuffling within the tolerance is still standing; a real move restarts the stand.
        StandWatch m;
        int early = 0;
        for (int i = 0; i < 20 * 19; ++i)
            early += m.update(Point{ static_cast<float>(i % 20), 0, 0 }, 0.05f) ? 1 : 0;
        CHECK(early == 0);
        CHECK(!m.update(Point{ 500, 0, 0 }, 0.05f)); // moved: a new stand
        CHECK(m.stood == 0.f);
        // The rate limit survives a restart: a walker that steps along the edge every 25 s says one
        // line per minute at most, not one per stand.
        StandWatch s;
        int said = 0;
        for (int i = 0; i < 20 * 300; ++i)
        {
            const float x = 100.f * static_cast<float>(i / (20 * 25));
            said += s.update(Point{ x, 0, 0 }, 0.05f) ? 1 : 0;
        }
        CHECK(said >= 4 && said <= 5);
        // clear() (arrived, or walking again) restarts the stand.
        StandWatch c;
        for (int i = 0; i < 20 * 15; ++i)
            c.update(edge, 0.05f);
        c.clear();
        int afterClear = 0;
        for (int i = 0; i < 20 * 15; ++i)
            afterClear += c.update(edge, 0.05f) ? 1 : 0;
        CHECK(afterClear == 0);
    }
    {
        // OT3-1611 give-up (s1570, hotfix 11): a walker stood at a cut edge goes back to the vanilla
        // leg after giveUpSecs when the drop is one vanilla may take, never over the void or a deep
        // fall (Akulakhan's lava, 3000 u: Dagoth Ur stays on the walkway).
        const Point edge{ 10203, -100674, 1380 };
        auto standFor = [&](CutWait& w, float secs, float drop) {
            bool yielded = false;
            for (float t = 0.f; t < secs; t += 0.05f)
                yielded = w.update(edge, 0.05f, drop) || yielded;
            return yielded;
        };
        CutWait a;
        CHECK(!standFor(a, 9.f, 400.f)); // not before 10 s
        CHECK(standFor(a, 1.5f, 400.f)); // an ordinary step down: yields
        CutWait dagoth;
        CHECK(!standFor(dagoth, 600.f, 3000.f)); // the lava: never, however long
        CutWait voidEdge;
        CHECK(!standFor(voidEdge, 600.f, -1.f)); // no ground at all: never
        CutWait moving;
        bool y = false;
        for (int i = 0; i < 20 * 60; ++i) // walking along (64 u a second): never "stood"
            y = moving.update(Point{ static_cast<float>(i) * 3.2f, 0, 0 }, 0.05f, 400.f) || y;
        CHECK(!y);
        CutWait c;
        standFor(c, 8.f, 400.f);
        c.clear();
        CHECK(!standFor(c, 8.f, 400.f)); // clear() restarts the wait
        CHECK(c.mayYield(1000.f) && !c.mayYield(1001.f) && !c.mayYield(-1.f));
    }
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
