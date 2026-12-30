// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_LEGTURN_HPP
#define OPENMW_MWMP_LEGTURN_HPP

#include <algorithm>
#include <cmath>

// OT3-3787: LEGS THAT GO WHERE THE BODY GOES.
//
// Who runs forward and to the side at once plays the run straight ahead and slides: at 45 degrees the foot on the ground
// slips about 55 units a step. In the picture the hips turn into the direction, the chest half of the way (a quarter with
// something in hand) and the head not at all. The way, the speed, the heading, and what others are told do not know of it
// (Animation::setPictureYaw), which is what OpenMW's own "turn to movement direction" cannot say.
namespace MWMP
{
    constexpr float sLegTurnRate = 6.2831853f; // radians a second
    constexpr float sLegTurnLeast = 0.14f; // 8 degrees: a copy steers by a little all the time

    /// @param side to the right  @param ahead  @param strafing the step to the side is played: it goes the right way already
    inline float legTurn(float side, float ahead, bool strafing)
    {
        if (strafing || std::abs(side) > std::abs(ahead) * 2.f)
            return 0.f;
        const float angle = ahead >= 0.f ? std::atan2(-side, ahead) : std::atan2(side, -ahead);
        return std::abs(angle) < sLegTurnLeast ? 0.f : angle;
    }

    inline float easeTurn(float from, float to, float duration)
    {
        const float step = sLegTurnRate * std::max(duration, 0.f);
        return from + std::clamp(to - from, -step, step);
    }
}

#endif
