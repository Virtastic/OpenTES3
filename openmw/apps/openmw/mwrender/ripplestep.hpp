// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_RIPPLESTEP_H
#define OPENMW_MWRENDER_RIPPLESTEP_H

// The water ripple map's clock, with no OSG and no GL, so the host can test it
// (server/test/ripplestep.test.ts compiles this header).
//   OT3-1174 (WR1): the map's size per tier (512 texels at 5 units a texel stepped at 30 Hz on
//   low: the same 2,560-unit area and wave speed, an eighth of the work; 1024 at 2.5 and 60 Hz
//   else), and its sleep: after kSleepAfter seconds without a stamp the field has decayed below
//   1% (0.98 a step, 0.98^240), so both passes stop until the next stamp, which clears the map.
//   OT3-1180 (WR2): the simulation runs at the map's rate whatever the frame rate (stepsFor).

#include <cmath>
#include <cstddef>

namespace MWRender::RippleStep
{
    /// The ripple map: texels a side, world units a texel, simulation steps a second.
    struct Layout
    {
        std::size_t mSize;
        float mWorldScale;
        double mFrequency;
    };

    /// The covered area (2,560 units) and the wave speed (0.53 texels a step) are the same for
    /// every size: a half-size map has texels twice as wide, stepped half as often.
    inline Layout layoutFor(int requestedSize)
    {
        if (requestedSize > 0 && requestedSize <= 512)
            return Layout{ 512, 5.f, 30.0 };
        return Layout{ 1024, 2.5f, 60.0 };
    }

    /// OT3-1180 (WR2): the most simulation steps one frame runs. The wave moves 0.53 texels and
    /// keeps 0.98 of its amplitude a step, so one step a frame below the map's rate made the rings
    /// crawl and linger (half speed, twice the half-life at 29 fps). Two catch up down to half the
    /// rate; a longer hitch drops the rest rather than stalling on a backlog.
    constexpr int kMaxSteps = 2;

    /// Steps this frame from the clock: adds the frame's duration to `remaining` (seconds not yet
    /// simulated), takes the whole ticks of `frequency` out and returns how many to run, at most
    /// maxSteps (fixedStep false: the old rule, one step whenever a tick is due).
    inline int stepsFor(double& remaining, double frameDuration, double frequency, bool fixedStep = true, int maxSteps = kMaxSteps)
    {
        remaining += frameDuration;
        const double ticks = std::floor(remaining * frequency);
        remaining -= ticks / frequency;
        if (ticks <= 0.0)
            return 0;
        if (!fixedStep)
            return 1;
        return ticks >= maxSteps ? maxSteps : static_cast<int>(ticks);
    }

    /// Seconds without a stamp after which the map sleeps.
    constexpr double kSleepAfter = 4.0;

    /// True when the map has had no stamp for longer than kSleepAfter (lastStamp < 0: never one).
    inline bool asleep(double now, double lastStamp)
    {
        return lastStamp < 0.0 || now - lastStamp > kSleepAfter;
    }
}

#endif
