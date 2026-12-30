// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_SHAREDLIGHTNING_H
#define OPENMW_MWMP_SHAREDLIGHTNING_H

#include "steadyroll.hpp"

#include <algorithm>
#include <cstdint>
#include <string>
#include <string_view>

// OT3-1693: ONE STORM, ONE LIGHTNING, pure (no engine headers), so the host compiler tests it
// (server/test/sharedlightning1693.test.ts).
//
// Every engine threw its own dice each frame: two friends side by side saw and heard different strikes. The die is
// taken from the region, the weather and the quarter second on the server's clock (each pong, to some tens of
// milliseconds) instead. Not from the game's clock: two players' may lie up to 0.02 game hours either side of the
// server's before anything corrects them (world.lua SLEW_MIN_HOURS), 2.4 real seconds each.

namespace MWMP
{
    constexpr std::int64_t sStrikeStepMs = 250;

    /// Calls strike(step, distance 0 to 3) for each strike since the last call. chance: of one strike in one step.
    /// last: the step asked last, -1 at first. A slow or stalled engine catches up on one second and no more.
    template <class Strike>
    void sharedStrikes(std::string_view region, int weather, float chance, std::int64_t serverMs, std::int64_t& last, Strike&& strike)
    {
        const std::int64_t step = serverMs / sStrikeStepMs;
        if (last < 0 || step + 8 < last) // the first time, or a clock set back by more than a correction
            last = step - 1;
        for (std::int64_t at = std::max(last + 1, step - 3); at <= step; ++at)
        {
            const std::string when = std::to_string(at);
            if (steadyRoll(when, region, 2 * weather, 0.f, 999999.f) < chance * 1000000.f)
                strike(at, static_cast<unsigned int>(steadyRoll(when, region, 2 * weather + 1, 0.f, 3.f)));
        }
        last = std::max(last, step); // a clock put back a little never repeats a strike
    }
}

#endif
