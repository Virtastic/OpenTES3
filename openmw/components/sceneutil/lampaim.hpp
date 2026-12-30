// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_LAMPAIM_H
#define OPENMW_COMPONENTS_SCENEUTIL_LAMPAIM_H

#include <algorithm>
#include <cmath>

/// OT3-1178: indoors, people's shadows fall away from the lamps near the player instead of along one fixed diagonal in
/// every room. Only the shadow map's camera turns: the room's directional light keeps Morrowind's direction, so no wall
/// changes shade as one walks. Same pass, same shaders.
/// Plain floats: wasm-build/lampaim-hosttest compiles this file by itself.
namespace SceneUtil::LampAim
{
    struct Vec
    {
        float x = 0.f, y = 0.f, z = 0.f;
    };

    inline float dot(const Vec& a, const Vec& b)
    {
        return a.x * b.x + a.y * b.y + a.z * b.z;
    }

    inline Vec unit(const Vec& v)
    {
        const float l = std::sqrt(dot(v, v));
        return l > 1e-6f ? Vec{ v.x / l, v.y / l, v.z / l } : Vec{ 0.f, 0.f, 1.f };
    }

    /// Toward Morrowind's interior light (RenderingManager::configureAmbient).
    inline Vec diagonal()
    {
        return unit({ -1.f, 0.785398f, 0.785398f });
    }

    /// The lowest a light may stand: sin 35 degrees. Lower and a shadow is longer than a man is tall one and a half
    /// times over, and shows on the far side of a wall (walls cast none).
    constexpr float sLowest = 0.5736f;

    /// The highest: sin 80 degrees. Straight overhead a light's bearing swings round at once. (The shadow map
    /// itself swaps its axes only for a light within 8 degrees of level from north or south: MWShadowTechnique::setBesideLight.)
    constexpr float sHighest = 0.9848f;

    /// A light this near counts for nothing, and fully only at sFull: the torch in the player's own hand must not swing
    /// everyone's shadow as they turn, nor a candle one walks past.
    constexpr float sNear = 40.f, sFull = 100.f;

    /// How far a side turned from the lamps is looked up toward them, so that it does not stand in its own body's shade
    /// (shaders lib/light/lampbias.glsl): through the largest creature one meets indoors, from its feet up.
    constexpr float sOwnShade = 256.f;

    /// One frame's lamps as seen from one point. Every lamp counts by its light there, which falls to 0 at its
    /// reach, so the answer moves smoothly as one walks: no lamp is ever picked or dropped. Lamps on opposite sides
    /// cancel out and leave the light overhead. Holds no pointer to a light.
    class Sum
    {
    public:
        void begin(const Vec& at)
        {
            mAt = at;
            mSum = {};
            mWeight = 0.f;
        }

        /// strength: the lamp's own brightness, without its flicker; reach: where its light ends.
        void add(const Vec& lamp, float strength, float reach)
        {
            const Vec to{ lamp.x - mAt.x, lamp.y - mAt.y, lamp.z - mAt.z };
            const float d = std::sqrt(dot(to, to));
            if (!(strength > 0.f) || !(d < reach) || d <= sNear)
                return;
            const float w = strength * (1.f - d / reach) * (1.f - d / reach)
                * std::clamp((d - sNear) / (sFull - sNear), 0.f, 1.f);
            const Vec dir = unit(to);
            mSum.x += dir.x * w;
            mSum.y += dir.y * w;
            mSum.z += dir.z * w;
            mWeight += w;
        }

        bool any() const { return mWeight > 1e-9f; }

        /// Toward the light, unit length, between sLowest and sHighest. A fifth of Morrowind's own direction is mixed in:
        /// it decides where lamps cancel out.
        Vec direction() const
        {
            const Vec own = diagonal();
            if (!any())
                return own;
            const Vec v = unit({ mSum.x / mWeight + own.x * 0.2f, mSum.y / mWeight + own.y * 0.2f,
                std::max(mSum.z / mWeight, 0.f) + own.z * 0.2f });
            const float z = std::clamp(v.z, sLowest, sHighest);
            const float flat = std::sqrt(v.x * v.x + v.y * v.y);
            if (z == v.z)
                return v;
            const Vec way = flat > 1e-4f ? Vec{ v.x / flat, v.y / flat, 0.f } : unit({ own.x, own.y, 0.f });
            const float k = std::sqrt(1.f - z * z);
            return { way.x * k, way.y * k, z };
        }

        const Vec& at() const { return mAt; }

    private:
        Vec mAt, mSum;
        float mWeight = 0.f;
    };

    /// The direction in use. It sets off only when the lamps ask for one more than 10 degrees away, takes about a second
    /// to get there and then stands exactly still: a shadow edge that creeps every frame shimmers.
    class Aim
    {
    public:
        /// A room was entered: for the first quarter second the lamps are taken at once, behind the loading screen.
        void reset()
        {
            mNow = mGoal = diagonal();
            mFresh = 0.25f;
            mMoving = false;
        }

        const Vec& now() const { return mNow; }

        void update(const Sum& lamps, float dt)
        {
            if (lamps.any())
            {
                const Vec want = lamps.direction();
                if (mFresh > 0.f)
                    mNow = mGoal = want;
                else if (dot(want, mGoal) < 0.98481f || (mMoving && dot(want, mGoal) < 0.99996f)) // 10 and 0.5 degrees
                {
                    mGoal = want;
                    mMoving = true;
                }
                mFresh -= std::min(dt, 0.1f);
            }
            if (!mMoving || !(dt > 0.f))
                return;
            const float k = 1.f - std::exp(-std::min(dt, 0.1f) / 0.3f);
            mNow = unit({ mNow.x + (mGoal.x - mNow.x) * k, mNow.y + (mGoal.y - mNow.y) * k, mNow.z + (mGoal.z - mNow.z) * k });
            if (dot(mNow, mGoal) > 0.99999f) // a quarter of a degree
            {
                mNow = mGoal;
                mMoving = false;
            }
        }

    private:
        Vec mNow = diagonal(), mGoal = diagonal();
        float mFresh = 0.25f;
        bool mMoving = false;
    };
}

#endif
