// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_MWWORLD_TIMEOFDAYCURVE_H
#define GAME_MWWORLD_TIMEOFDAYCURVE_H

namespace MWWorld
{
    /// OT3-1515: dawn or dusk of one number (a colour channel, a fog depth): from its value before (t = 0) by the
    /// value at the key hour in the middle (t = 1) to the value after (t = 2). The original goes in two straight
    /// lines: the change starts, bends and stops at once. This passes the same three values at the same hours,
    /// starts and stops gently, and rests at the middle only where the value turns round there; one that goes on
    /// in the same direction passes through at the harmonic mean of the two slopes. It never leaves the range of
    /// its two neighbours (a monotone cubic, Fritsch and Carlson).
    inline float timeOfDayCurve(float before, float middle, float after, float t)
    {
        const float first = middle - before, second = after - middle;
        const float slope = first * second > 0.f ? 2.f * first * second / (first + second) : 0.f;
        if (t <= 0.f)
            return before;
        if (t >= 2.f)
            return after;
        if (t <= 1.f)
            return before + first * t * t * (3.f - 2.f * t) + slope * t * t * (t - 1.f);
        t -= 1.f;
        return middle + second * t * t * (3.f - 2.f * t) + slope * t * (1.f - t) * (1.f - t);
    }
}

#endif
