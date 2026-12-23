// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_TOLDMEAL_H
#define OPENMW_MWMP_TOLDMEAL_H

#include <algorithm>
#include <cmath>
#include <optional>

// Finding 1521: AN INGREDIENT THAT WORKED FOR ITS EATER, on another engine of theirs. Pure (no engine headers), so the
// host compiler tests it (server/test/mealtold1521.test.ts).
//
// Eating is a roll against `chance` (spellutil.cpp rollIngredientEffect): it fails, or the roll makes the strength and
// the length. The other engine is told the strength and rolls nothing. The length is not told: it is the longest a meal
// of that strength can last, and the eater's own engine says when it is over.

namespace MWMP
{
    struct ToldMeal
    {
        int magnitude;
        int duration;
    };

    /// `chance`: the eater's at full fatigue. `told`: nothing for an effect without a strength (Water Walking).
    inline ToldMeal toldMeal(float chance, float baseCost, bool lasts, std::optional<float> told)
    {
        const float longest = 0.25f * std::max(0.f, chance);
        const float perPoint = 0.1f * std::max(baseCost, 0.01f) / (lasts ? 0.05f : 1.f);
        const float strongest = std::max(1.f, std::floor(longest / perPoint));
        const float magnitude = std::clamp(told.value_or(1.f), 1.f, strongest);
        const float length = told ? std::min(longest, (magnitude + 1.f) * perPoint) : longest;
        return { static_cast<int>(magnitude), lasts ? std::max(1, static_cast<int>(length)) : 1 };
    }
}

#endif
