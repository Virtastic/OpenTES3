// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_BLOCKEDWALK_H
#define OPENMW_MWMP_BLOCKEDWALK_H

// OT3-1063 finding 523: WHICH WAY A WALKER THAT IS STUCK STEPS ASIDE. MWMechanics::ObstacleCheck has seven
// ways to step, to be tried one after the other, but it kept the last one for good: "left and forward", every
// time, for every walker. With a wall on the left nothing ever ended it.
//
// A step aside is not planned by anybody, so it only goes where the walker can walk back from: never over an
// edge, into water it would swim in, or onto lava. Asked twice: for the whole step when a way is picked, and
// in every frame of the step for the ground right beside the body, since a body slides along what it meets and
// turns with its path.
//
// Engine free, so server/test/blockedwalk.test.ts compiles and runs it.

#include <algorithm>
#include <cmath>
#include <cstddef>

namespace MWMP
{
    /** The next way to step after `current` that `allowed(index)` lets the walker take; `count` when there
     *  is none. */
    template <class Allowed>
    std::size_t nextEvadeDirection(std::size_t current, std::size_t count, Allowed&& allowed)
    {
        for (std::size_t i = 1; i <= count; ++i)
        {
            const std::size_t next = (current + i) % count;
            if (allowed(next))
                return next;
        }
        return count;
    }

    /** Finding 1231: how long a step aside lasts, after `inVain` of them that led nowhere. A second is what the engine
     *  takes, and for a slow walker that is a hand's breadth: before a cart or three people abreast it stepped
     *  aside and back for good. When every way has been tried once, each round is a second longer, up to
     *  sStepAsideMax units; a fast walker's second is as much already. */
    constexpr unsigned sWaysAside = 7;
    constexpr float sStepAsideMax = 300.f;
    constexpr float sStepAsideMaxSeconds = 5.f;

    inline float stepAsideSeconds(unsigned inVain, float speed)
    {
        const float longest = std::fmin(sStepAsideMaxSeconds, sStepAsideMax / std::fmax(speed, 1.f));
        return std::fmax(1.f, std::fmin(1.f + static_cast<float>(inVain / sWaysAside), longest));
    }

    /** Has it got past? It has walked freely for longer than the way back from its last step takes, and then
     *  the length of two bodies (finding 1232: it may be walking past people). */
    inline bool hasGotRound(float headway, unsigned inVain, float speed)
    {
        return inVain > 0 && headway > 1.f + 2.f * stepAsideSeconds(inVain - 1, speed) + 240.f / std::fmax(speed, 1.f);
    }

    /** What is under a point: the floor (NaN: none within reach), how deep the water stands on it, and
     *  whether it hurts who stands on it. */
    struct StepGround
    {
        float mZ = 0.f;
        float mWater = 0.f;
        bool mHurts = false;
    };

    constexpr float sStepSample = 32.f; // between two samples, at most
    constexpr float sStepDrop = 40.f; // lower than that from one sample to the next: no way back up
    constexpr float sStepProbeUp = 64.f; // the samples are taken from this far above the last floor

    /** May a walker step from (x, y, z) over (dx, dy) and walk back? `ground(x, y, zTop, depth)` samples.
     *  `maxWater`: the deepest water it
     *  still walks in. A walker that has no floor under itself is falling already, and not asked. */
    template <class Ground>
    bool isStepSafe(float x, float y, float z, float dx, float dy, float maxWater, Ground&& ground)
    {
        const StepGround here = ground(x, y, z + sStepProbeUp, sStepProbeUp + sStepDrop);
        if (std::isnan(here.mZ))
            return true;
        const float deepest = std::fmax(maxWater, here.mWater);
        const int samples = std::max(1, static_cast<int>(std::ceil(std::hypot(dx, dy) / sStepSample)));
        float last = here.mZ;
        for (int i = 1; i <= samples; ++i)
        {
            const float f = static_cast<float>(i) / static_cast<float>(samples);
            const StepGround at
                = ground(x + dx * f, y + dy * f, last + sStepProbeUp, sStepProbeUp + sStepDrop);
            if (std::isnan(at.mZ) || at.mWater > deepest || (at.mHurts && !here.mHurts))
                return false;
            if (at.mZ > last + sStepDrop)
                return true; // a wall or a crate: the body gets no further that way
            last = at.mZ;
        }
        return true;
    }

    /** The same for the ground a body can be on within the next `reach` units of its step toward (dx, dy) (any
     *  length): that way, or along something in front of it, which takes it no further than the cosine of the
     *  angle between. */
    template <class Ground>
    bool isBesideSafe(float x, float y, float z, float dx, float dy, float reach, float maxWater, Ground&& ground)
    {
        const float length = std::hypot(dx, dy);
        if (!(length > 0.f))
            return true;
        const float ux = dx / length * reach, uy = dy / length * reach;
        return isStepSafe(x, y, z, ux, uy, maxWater, ground)
            && isStepSafe(x, y, z, (ux + uy) * 0.5f, (uy - ux) * 0.5f, maxWater, ground)
            && isStepSafe(x, y, z, (ux - uy) * 0.5f, (uy + ux) * 0.5f, maxWater, ground);
    }

    /** A wanderer's step aside stays where it wanders: within its distance of home (plus half a step), or no
     *  further from home than it is. */
    inline bool staysNearHome(float fromHome, float toHome, float wanderDistance)
    {
        return toHome <= wanderDistance + 64.f || toHome <= fromHome;
    }
}

#endif
