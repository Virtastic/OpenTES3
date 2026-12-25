// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver for mwmp/chaserange.hpp (OT3-1063 finding 805), run by server/test/chaserange.test.ts.
#include "chaserange.hpp"

#include <cmath>
#include <cstdio>

namespace
{
    int checks = 0, failed = 0;
    void check(const char* what, bool ok, float got = 0.f)
    {
        ++checks;
        if (!ok && ++failed)
            std::printf("FAIL %s (%.0f)\n", what, got);
    }

    constexpr float kRange = 7168.f; // [Game] actors processing range
    constexpr float kEdge = 12000.f; // the unloaded cells, from the town

    struct Guard
    {
        float x = 0.f;
        bool chasing = false;
        int picks = 0;
        // One second: a friend stands at 0, so the peer runs this guard while it is within kRange of them.
        void second(float thief)
        {
            if (std::fabs(x) > kRange)
                return;
            const float d = thief - x, sqr = d * d;
            if (chasing && MWMP::chaseLost(sqr, kRange))
                chasing = false;
            if (!chasing && MWMP::chasePicks(sqr, kRange))
            {
                chasing = true;
                ++picks;
            }
            const float to = chasing ? thief : 0.f; // the chase, or AiInternalTravel home
            const float step = std::fmin(300.f, std::fabs(to - x));
            x = std::fmin(kEdge, x + (to < x ? -step : step));
        }
    };
}

int main()
{
    Guard g;
    for (int t = 0; t < 5; ++t)
        g.second(1500.f);
    check("a thief in the street is chased", g.chasing && g.x > 1000.f, g.x);
    for (int t = 0; t < 120; ++t)
        g.second(90000.f); // Recall
    check("the thief Recalled: the guard is back at the post, not at the edge of the map", g.x == 0.f, g.x);
    for (int t = 0; t < 3; ++t)
        g.second(1500.f);
    check("the thief comes back: chased again", g.chasing && g.picks == 2, static_cast<float>(g.picks));

    // A thief running along the edge of the range is not dropped and picked every frame.
    Guard e;
    e.chasing = true;
    int flips = 0;
    for (int t = 0; t < 200; ++t)
    {
        const float d = kRange + (t % 2 ? 200.f : -200.f);
        const bool was = e.chasing;
        if (e.chasing ? MWMP::chaseLost(d * d, kRange) : MWMP::chasePicks(d * d, kRange))
            e.chasing = !e.chasing;
        flips += was != e.chasing;
    }
    check("no flicker at the edge of the range", flips == 0, static_cast<float>(flips));
    check("nobody is picked beyond the range", !MWMP::chasePicks((kRange + 1.f) * (kRange + 1.f), kRange));
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
