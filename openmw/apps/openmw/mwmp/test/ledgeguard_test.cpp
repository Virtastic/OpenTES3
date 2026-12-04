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
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
