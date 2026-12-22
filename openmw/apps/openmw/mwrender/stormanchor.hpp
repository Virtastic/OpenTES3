// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_STORMANCHOR_H
#define OPENMW_MWRENDER_STORMANCHOR_H

#include <cmath>

namespace MWRender
{
    /// OT3-1651: the blizzard's flakes hold their place in the world while the player walks, as rain and snow do.
    /// Their wrap-around box does not fit the blizzard: its two emitters (meshes/blizzard.nif) are a band 2048
    /// units wide across the wind and some 2600 to 3000 units upwind, and a flake is blown past the player, ever
    /// faster (about 1200 units a second there), for thousands of units. So a flake is moved back by what the
    /// player walked, and only across the wind, where the band is filled evenly, does one that leaves it on one
    /// side come in on the other. Along the wind the emitters send new ones. The height stays as it was.
    namespace StormAnchor
    {
        inline constexpr float kWidth = 2048.f;
        /// Farther in one frame is a teleport: the storm comes along.
        inline constexpr float kJump = 512.f;

        /// x, y: a flake's place from the player. moved: the player's step. across: unit, square to the wind.
        inline void hold(float& x, float& y, float movedX, float movedY, float acrossX, float acrossY)
        {
            if (movedX * movedX + movedY * movedY <= kJump * kJump)
            {
                x -= movedX;
                y -= movedY;
            }
            const float side = x * acrossX + y * acrossY;
            const float back = kWidth * std::floor(side / kWidth + 0.5f);
            x -= acrossX * back;
            y -= acrossY * back;
        }
    }
}

#endif
