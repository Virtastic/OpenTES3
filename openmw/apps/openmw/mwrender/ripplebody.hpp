// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_RIPPLEBODY_H
#define OPENMW_MWRENDER_RIPPLEBODY_H

// OT3-1196: how large and how strong a ring a body presses into the water ([Water] web ripple bodies), with no OSG
// and no GL, so the host can test it (server/test/ripplebody.test.ts compiles this header). Every body used to press
// the same ring, 24 units across and of full strength: a rat, a guar and an arrow.

#include <algorithm>
#include <cmath>

namespace MWRender::RippleBody
{
    struct Stamp
    {
        float mRadius; // units
        float mStrength; // 1: the water is pressed as deep as every ring was before
    };

    /// Every ring as it was: the setting off, and a body whose size is not known.
    constexpr Stamp sSame{ 12.f, 1.f };

    /// A ring thinner than two texels of the ripple map (2.5 units each, 5 on low) falls between them.
    inline float leastRadius(float worldScale)
    {
        return 2.f * worldScale;
    }

    /// An arrow or a bolt that hits the water: small, and as hard as it comes in.
    inline Stamp arrow(float worldScale)
    {
        return { std::max(4.f, leastRadius(worldScale)), 1.f };
    }

    /// `halfX`, `halfY`: half the body's collision box, `speed`: units a second over the ground. One who stands
    /// still keeps a third of the strength, as breathing and shifting do.
    inline Stamp body(float halfX, float halfY, float speed, float worldScale)
    {
        const float half = std::max(halfX, halfY);
        const float strength = 0.35f + 0.65f * std::clamp(speed / 200.f, 0.f, 1.f);
        const float radius = half > 0.f ? std::clamp(0.6f * half, 6.f, 60.f) : sSame.mRadius;
        return { std::max(radius, leastRadius(worldScale)), strength };
    }

    /// The speed of a body from where it is each frame, so it is the same for the player, people, creatures and
    /// friends, and needs no message. Positions come in steps (the physics' own rate, a friend's news), so it is
    /// smoothed over a quarter of a second.
    class Speed
    {
    public:
        float update(float x, float y, float dt)
        {
            if (dt <= 0.f)
                return mSpeed;
            const float now = std::hypot(x - mX, y - mY) / dt;
            // A door, a teleport, a friend put right: nobody swam that. The first reading has no way behind it.
            if (mKnown && now < 3000.f)
                mSpeed += (now - mSpeed) * (1.f - std::exp(-dt / 0.25f));
            mX = x;
            mY = y;
            mKnown = true;
            return mSpeed;
        }

    private:
        float mX = 0.f;
        float mY = 0.f;
        float mSpeed = 0.f;
        bool mKnown = false;
    };
}

#endif
