// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_FALLFOOT_H
#define OPENMW_MWRENDER_FALLFOOT_H

// OT3-1257, OT3-1248: where the waterfalls of the original meet the water, with no OSG and no GL, so the host can test
// it (server/test/fallfoam.test.ts and fallripple.test.ts compile this header). A fall is a sheet that ends; nothing told the water below it.

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <string_view>

#include "ripplebody.hpp"

namespace MWRender::FallFoot
{
    /// The middle of the sheet's lowest edge, in the mesh's own units: `mForward` before the mesh's origin, `mDown`
    /// below it. in_om_waterfall is not here: none of the six in the game ends at its cell's water.
    struct Foot
    {
        std::string_view mModel;
        float mForward;
        float mDown;
    };

    constexpr std::array<Foot, 4> sFeet{ {
        { "ex_vivec_waterfall_01.nif", 70.f, 112.f },
        { "ex_vivec_waterfall_03.nif", 142.f, 219.f },
        { "ex_vivec_waterfall_05.nif", 238.f, 239.f },
        { "in_om_waterfall_small.nif", 150.f, 219.f },
    } };

    constexpr float sHalfWidth = 72.f; // of all four sheets
    constexpr float sReach = 40.f; // so far over or under the water a sheet may end and still land in it

    /// A fall that stands in the world: its foot and half its width.
    struct Fall
    {
        float mX;
        float mY;
        float mZ;
        float mHalf;
    };

    /// The foot of a model by its path (lower case, as the engine keeps them), or null: not a fall.
    inline const Foot* find(std::string_view path)
    {
        const std::size_t slash = path.find_last_of('/');
        const std::string_view name = slash == std::string_view::npos ? path : path.substr(slash + 1);
        for (const Foot& foot : sFeet)
            if (foot.mModel == name)
                return &foot;
        return nullptr;
    }

    /// `turn`: about the z axis, as the game has it. The three tilted falls end nowhere near water.
    inline Fall place(const Foot& foot, float x, float y, float z, float turn, float scale)
    {
        return { x - std::sin(turn) * foot.mForward * scale, y - std::cos(turn) * foot.mForward * scale,
            z - foot.mDown * scale, sHalfWidth * scale };
    }

    /// The falls that land in the water nearest to the eye, each with its share (0..1). One that is far away, or about
    /// to lose its place to another, fades out first, so nothing pops as the player walks.
    template <std::size_t Most>
    class Nearest
    {
    public:
        struct Entry
        {
            Fall mFall;
            float mDistance;
            float mShare;
        };

        /// Full strength up to `from` units from the eye, none from `to` on.
        Nearest(float eyeX, float eyeY, float water, float from, float to)
            : mEyeX(eyeX)
            , mEyeY(eyeY)
            , mWater(water)
            , mFrom(from)
            , mTo(to)
        {
        }

        void add(const Fall& fall)
        {
            const float distance = std::hypot(fall.mX - mEyeX, fall.mY - mEyeY);
            if (std::abs(fall.mZ - mWater) > sReach || !(distance < mTo))
                return;
            if (mHeld > Most && distance >= mEntries[Most].mDistance)
                return;
            std::size_t i = mHeld > Most ? Most : mHeld++;
            for (; i > 0 && mEntries[i - 1].mDistance > distance; --i)
                mEntries[i] = mEntries[i - 1];
            mEntries[i] = { fall, distance, 0.f };
        }

        /// How many there are, nearest first; at() is good after this.
        std::size_t finish()
        {
            const float next = mHeld > Most ? mEntries[Most].mDistance : std::numeric_limits<float>::infinity();
            const std::size_t count = std::min(mHeld, Most);
            for (std::size_t i = 0; i < count; ++i)
            {
                const float gone = std::clamp((mEntries[i].mDistance - mFrom) / (mTo - mFrom), 0.f, 1.f);
                mEntries[i].mShare = std::min((next - mEntries[i].mDistance) / 250.f, 1.f) * (1.f - gone);
            }
            return count;
        }

        const Entry& at(std::size_t i) const { return mEntries[i]; }

    private:
        float mEyeX;
        float mEyeY;
        float mWater;
        float mFrom;
        float mTo;
        std::array<Entry, Most + 1> mEntries{}; // one more than are given out: the next in line
        std::size_t mHeld = 0;
    };

    /// The foam: at most this many places (lib/water/fallfoam.glsl holds as many), 180 units across for a fall of
    /// the usual size, faded out where it would be a few pixels.
    constexpr std::size_t sFoams = 6;
    using Foams = Nearest<sFoams>;
    constexpr float sFoamFrom = 2000.f;
    constexpr float sFoamTo = 3500.f;
    constexpr float sFoamRadius = 1.25f; // of half the width

    /// OT3-1248: the rings. The ripple map lies round the player and is faded out 1,024 units off, so a fall farther
    /// away stirs nothing and lets the map sleep. Every stamp is looked at for every texel: four on the large map, two on
    /// the small one of low.
    constexpr std::size_t sRings = 4;
    constexpr std::size_t sRingsLow = 2;
    constexpr float sRingFrom = 850.f;
    constexpr float sRingTo = 1100.f;

    /// How a fall presses the water at `time` (seconds). It throbs by three tenths, two to three times a second; the
    /// pace and the beat come from its place, so neighbours do not keep step.
    inline RippleBody::Stamp ring(const Fall& fall, float share, double time, float worldScale)
    {
        const auto x = static_cast<std::uint32_t>(static_cast<std::int32_t>(fall.mX));
        const auto y = static_cast<std::uint32_t>(static_cast<std::int32_t>(fall.mY));
        const std::uint32_t hash = (x * 73856093u) ^ (y * 19349663u);
        const double own = static_cast<double>((hash >> 7) & 1023u) / 1024.0;
        const double throb = std::sin(6.283185307179586 * ((2.0 + own) * time + own * 7.0));
        return { std::clamp(0.6f * fall.mHalf, RippleBody::leastRadius(worldScale), 60.f),
            0.6f * share * (1.f + 0.3f * static_cast<float>(throb)) };
    }
}

#endif
