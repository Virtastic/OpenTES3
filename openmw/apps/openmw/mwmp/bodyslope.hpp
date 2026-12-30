// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_BODYSLOPE_HPP
#define OPENMW_MWMP_BODYSLOPE_HPP

#include <algorithm>
#include <cmath>
#include <iterator>
#include <string_view>

// OT3-3786: BODIES THAT LIE AND STAND ALONG THE GROUND.
//
// Every body is drawn upright, so on a slope one end of a dead guar is in the hill and the other in the air. In the picture
// the fallen, and beasts that go on four legs or more, are turned about their feet as the ground under them slopes. Where
// they are, what they collide with, what hits them and what others are told stay as they were.
namespace MWMP
{
    struct Slope
    {
        float mEast = 0.f; // units up for one unit east
        float mNorth = 0.f;
        bool level() const { return mEast == 0.f && mNorth == 0.f; }
    };

    constexpr float sSteepest = 0.57735f; // 30 degrees
    // Above and below the feet, beside how far out it is looked for: ground of 45 degrees is found, also from a body that hovers.
    constexpr float sLookUp = 16.f, sLookDown = 24.f;
    constexpr float sLookAgain = 16.f; // units moved
    constexpr float sLooksEvery = 0.1f; // seconds, at the most often
    constexpr float sLookRange = 2048.f; // 29 m: who walks further off keeps the slope they have

    struct Ground
    {
        bool mHit = false;
        float mHeight = 0.f;
    };

    /// How far from the feet to look, from the half sizes of the body.
    inline float slopeReach(float halfX, float halfY, float halfZ)
    {
        return std::clamp(std::max({ halfX, halfY, halfZ * 0.7f }), 32.f, 96.f);
    }

    /// Up for one unit from b to a. 0 where it is no slope: nothing there (a bridge's edge), or a bend (a crate, a ledge).
    inline float riseBetween(Ground a, Ground b, Ground middle, float reach)
    {
        if (!a.mHit || !b.mHit || !middle.mHit || std::abs(a.mHeight + b.mHeight - 2.f * middle.mHeight) > reach * 0.4f)
            return 0.f;
        return (a.mHeight - b.mHeight) / (2.f * reach);
    }

    inline Slope slopeUnder(Ground middle, Ground east, Ground west, Ground north, Ground south, float reach)
    {
        Slope s{ riseBetween(east, west, middle, reach), riseBetween(north, south, middle, reach) };
        const float steep = std::sqrt(s.mEast * s.mEast + s.mNorth * s.mNorth);
        if (steep > sSteepest)
        {
            s.mEast *= sSteepest / steep;
            s.mNorth *= sSteepest / steep;
        }
        return s;
    }

    /// Nearly there after 0.2 s, and there for good soon after.
    inline Slope easeSlope(Slope from, Slope to, float duration)
    {
        const float part = 1.f - std::exp(-15.f * std::max(duration, 0.f));
        const Slope s{ from.mEast + (to.mEast - from.mEast) * part, from.mNorth + (to.mNorth - from.mNorth) * part };
        return std::abs(to.mEast - s.mEast) + std::abs(to.mNorth - s.mNorth) < 0.002f ? to : s;
    }

    /// Goes on four legs or more, or on its belly. The game's files do not say it, so by the name of the shape.
    /// Not guar, alit, kagouti, clannfear and the verminous fabricant (two legs), nor what flies or swims, nor the kwama
    /// queen: she never walks, and lies far behind her feet.
    inline bool walksOnAllFours(std::string_view model)
    {
        constexpr std::string_view shapes[] = { "bear_black_larger", "bear_blond_larger", "bear_brown_larger", "cavemudcrab",
            "durzog", "durzog_collar", "g_centurionspider", "hircine_bear_larger", "hircinewolf", "horker",
            "horker_larger", "icemraider", "kwama forager", "kwama worker", "minescrib", "mount", "nixhound", "packrat",
            "rust rat", "shalk", "undeadwolf_2", "wolf_black", "wolf_red", "wolf_white" };
        const std::size_t slash = model.find_last_of("/\\");
        std::string_view name = slash == std::string_view::npos ? model : model.substr(slash + 1);
        const std::size_t dot = name.find_last_of('.');
        name = name.substr(0, dot);
        return std::any_of(std::begin(shapes), std::end(shapes), [&](std::string_view s) {
            return s.size() == name.size() && std::equal(s.begin(), s.end(), name.begin(), [](char a, char b) {
                return a == (b >= 'A' && b <= 'Z' ? static_cast<char>(b - 'A' + 'a') : b);
            });
        });
    }
}

#endif
