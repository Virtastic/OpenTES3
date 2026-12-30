// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_STORMGRIT_H
#define OPENMW_MWRENDER_STORMGRIT_H

#include <algorithm>
#include <array>
#include <cmath>

namespace MWRender
{
    /// OT3-1291: grit that streaks past the eye in an ash or blight storm. The game's storm has 100 black flakes in a column of a thousand
    /// units, next to none of them near the eye. Here the same flake, drawn out along its way, fills a box around the player, and
    /// one that leaves it on one side comes in on the other, as rain does. +y is downwind.
    namespace StormGrit
    {
        using Vec = std::array<float, 3>;

        /// The box, in units: across, along and up. The player stands in its middle.
        inline constexpr Vec kBox{ 1200.f, 1200.f, 600.f };
        /// Units a second, times 0.75 to 1.25: twice the fastest puff, as fast as the game's own flakes fall.
        inline constexpr float kSpeed = 900.f;
        /// Half the length and half the width of the picture. The flake fills about half of it, so the streak is as long as its way in a
        /// sixtieth of a second.
        inline constexpr float kLong = 15.f;
        inline constexpr float kWide = 0.75f;

        inline float smooth(float from, float to, float x)
        {
            const float t = std::clamp((x - from) / (to - from), 0.f, 1.f);
            return t * t * (3.f - 2.f * t);
        }

        /// How much of it is seen, by its place from the eye: none on the lens, and none at the sides of the box, where one comes or goes.
        /// In the round: the box stands north and south, the storm does not.
        inline float seen(const Vec& place)
        {
            const float away = std::sqrt(place[0] * place[0] + place[1] * place[1] + place[2] * place[2]);
            const float level = std::sqrt(place[0] * place[0] + place[1] * place[1]);
            return smooth(60.f, 140.f, away) * (1.f - smooth(420.f, 590.f, level))
                * (1.f - smooth(220.f, 295.f, std::abs(place[2])));
        }

        /// The turn about its way (+y) that shows its face to the eye, for osgParticle, whose quad lies along x and y.
        inline float turn(const Vec& place) { return std::atan2(place[0], place[2]); }
    }
}

#endif
