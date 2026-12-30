// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_BODYSPLASH_H
#define OPENMW_MWRENDER_BODYSPLASH_H

// Splashes in the water (OT3-1207), with no OSG, so the host can test the rules (server/test/bodysplash.test.ts
// compiles this header); bodysplashes.cpp draws them. A splash is read from where a body is from frame to frame:
// the same for the player, people, creatures and friends, and nothing is sent. Units: 70 to the metre, seconds.

#include <algorithm>
#include <cmath>

namespace MWRender::BodySplash
{
    constexpr float kGravity = 627.2f; // the engine's own, 8.96 m/s2
    constexpr float kMinFall = 40.f; // more than a stair's step (34)
    constexpr float kMinSpeed = 160.f; // downwards; a fall of kMinFall ends at 224, read a little late
    constexpr float kJump = 3000.f; // nobody moves so fast: a door, a spell, a correction
    constexpr float kFar = 3000.f; // no splash beyond this from the player: a drop is smaller than a pixel there
    constexpr int kMaxDrops = 240; // in the air at once, all splashes together
    constexpr int kMaxFoam = 160; // patches on the water at once
    constexpr float kFoamLift = 1.f; // above the water, so that they do not flicker with it

    /// What is remembered of one body from frame to frame.
    struct Track
    {
        bool mKnown = false;
        float mX = 0.f, mY = 0.f, mZ = 0.f, mWater = 0.f;
        float mDown = 0.f; // speed downwards, smoothed over 0.08 s
        float mFallen = 0.f; // how far it has come down without a stop
        float mTime = 0.f; // and in what time
        float mStill = 0.f; // for how long it has not come down
        bool mGrounded = false;
        bool mLeft = false; // the ground was known, and it left it: a fall for certain
    };

    /// The speed downwards with which the feet fell through the water in this frame, or 0.
    /// Who runs down a bank comes down as fast as who falls, but evenly: a fall gathers speed, so that at its end it is
    /// nearly twice as fast as on the whole. That holds for a friend too, of whom one knows only the places.
    /// `grounded`: known to stand on the ground now (only the player's own body says so reliably).
    inline float entrySpeed(Track& track, float x, float y, float z, float water, float dt, bool grounded = false)
    {
        if (dt <= 0.f)
            return 0.f;
        const Track before = track;
        track.mKnown = true;
        track.mX = x;
        track.mY = y;
        track.mZ = z;
        track.mWater = water;
        track.mGrounded = grounded;
        const float dx = x - before.mX, dy = y - before.mY, dz = z - before.mZ;
        const bool moved = !before.mKnown || before.mWater != water
            || dx * dx + dy * dy + dz * dz > kJump * kJump * dt * dt;
        // One frame without a step is no stop: a friend's picture may stand still in the middle of a fall.
        track.mStill = dz > -5.f * dt ? before.mStill + dt : 0.f;
        if (moved || dz > 0.f || before.mGrounded || track.mStill > 0.1f)
        {
            track.mDown = 0.f;
            track.mFallen = 0.f;
            track.mTime = 0.f;
            track.mLeft = before.mGrounded;
            if (moved || dz >= 0.f || (before.mGrounded && grounded))
                return 0.f;
        }
        track.mFallen += -dz;
        track.mTime += dt;
        const float last = track.mDown;
        track.mDown += (-dz / dt - last) * std::min(1.f, dt / 0.08f);

        if (!(before.mZ > water && z <= water))
            return 0.f;
        // The floor may have stopped it in the same frame: then the speed of the frame before counts.
        const float speed = std::max(last, track.mDown);
        const bool gathered = track.mLeft
            || (speed * track.mTime >= 1.35f * track.mFallen // faster than on the whole
                && speed * speed >= 1.1f * kGravity * track.mFallen); // about as fast as a fall from there makes it
        return gathered && track.mFallen >= kMinFall && speed >= kMinSpeed ? speed : 0.f;
    }

    /// OT3-1215: what is remembered of a body for the foam behind it.
    struct Wake
    {
        bool mKnown = false;
        float mX = 0.f, mY = 0.f;
        float mPace = 0.f; // over the ground, smoothed over 0.15 s
        float mWay = 0.f; // since the last patch
    };

    constexpr float kMinPace = 60.f; // slower than any walk

    /// How strong a patch of foam is due where the body is now (0.35 to 1), or 0. `wades`: in the water, not under it.
    /// 12 patches a second at most, so nine bodies at a run fill kMaxFoam.
    inline float foamDue(Wake& wake, float x, float y, bool wades, float dt)
    {
        if (dt <= 0.f)
            return 0.f;
        const float dx = x - wake.mX, dy = y - wake.mY, way = std::sqrt(dx * dx + dy * dy);
        const bool follows = wake.mKnown && wades && way <= kJump * dt;
        wake.mKnown = wades;
        wake.mX = x;
        wake.mY = y;
        if (!follows)
        {
            wake.mPace = 0.f;
            wake.mWay = 0.f;
            return 0.f;
        }
        wake.mPace += (way / dt - wake.mPace) * std::min(1.f, dt / 0.15f);
        if (wake.mPace < kMinPace)
        {
            wake.mWay = 0.f;
            return 0.f;
        }
        wake.mWay += way;
        if (wake.mWay < std::max(14.f, wake.mPace / 12.f))
            return 0.f;
        wake.mWay = 0.f;
        return std::clamp((wake.mPace - kMinPace) / 240.f, 0.35f, 1.f);
    }

    /// Half the side of a fresh patch behind a body this wide; it grows to 2.2 times that.
    inline float foamSize(float halfWidth)
    {
        return std::clamp(halfWidth * 0.5f, 4.f, 24.f);
    }

    /// One splash.
    struct Burst
    {
        int mDrops; // thrown up
        int mFoam; // patches left on the water
        float mRadius; // of the ring they rise from
        float mUp; // the fastest drop's speed
        float mSize; // half the length of a drop
    };

    constexpr Burst kArrow{ 8, 0, 3.f, 190.f, 3.f }; // up to 29 units high
    constexpr Burst kBolt{ 12, 1, 6.f, 230.f, 4.f }; // up to 42

    /// `halfWidth`: half the wider side of the body's box (a man 29, a rat 12, a guar 50).
    inline Burst bodyBurst(float speed, float halfWidth)
    {
        const float hard = std::clamp((speed - kMinSpeed) / 440.f, 0.f, 1.f);
        const float wide = std::clamp(halfWidth / 29.f, 0.4f, 1.6f);
        Burst burst;
        burst.mDrops = std::min(80, static_cast<int>((24.f + 40.f * hard) * wide));
        burst.mFoam = 2 + static_cast<int>(3.f * hard * wide);
        burst.mRadius = std::clamp(halfWidth, 6.f, 60.f);
        // 60 to 130 units high for a man: over his head only after a long fall.
        burst.mUp = (230.f + 170.f * hard) * std::sqrt(std::min(wide, 1.2f));
        burst.mSize = 5.f + 3.f * hard;
        return burst;
    }

    /// One drop: where from the middle it starts, how it flies, and how long: it is over when it is back at the water.
    struct Drop
    {
        float mX, mY, mVx, mVy, mVz, mSize, mLife;
    };

    /// `a` to `d`: random numbers from 0 to 1.
    inline Drop dropOf(const Burst& burst, float a, float b, float c, float d)
    {
        const float angle = a * 6.2831853f, x = std::cos(angle), y = std::sin(angle);
        const float from = burst.mRadius * (0.5f + 0.5f * b), up = burst.mUp * (0.35f + 0.65f * c);
        const float out = up * (0.15f + 0.3f * d);
        return Drop{ x * from, y * from, x * out, y * out, up, burst.mSize * (0.5f + b), 2.f * up / kGravity };
    }

    /// The part of its way from one place to the next at which something fell through the water, or -1.
    inline float through(float before, float after, float water)
    {
        return before > water && after <= water ? (before - water) / (before - after) : -1.f;
    }
}

#endif
