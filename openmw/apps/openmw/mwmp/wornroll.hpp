// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_WORNROLL_H
#define OPENMW_MWMP_WORNROLL_H

#include <optional>
#include <string>
#include <string_view>
#include <vector>

// Finding 916: ONE ROLL PER WEARING, pure (no engine headers), so the host compiler tests it
// (server/test/wornroll916.test.ts).
//
// An item the player enchanted with a constant effect of a range (Fortify Strength 1 to 25) is rolled when it is put
// on, and players put it on again until the roll is good. The owner's engine and the sim peer's body each rolled. The
// owner's roll is the one that counts now: it travels with the worn items, and the body uses it. The range of the
// engine's own record bounds it, so nobody is told a size the item cannot have.

namespace MWMP
{
    struct WornRoll
    {
        int mSlot;
        std::string mItem; // the record worn in that slot, so that a roll never lands on the item before or after it
        int mEffect;
        float mSize;
    };

    inline bool sameId(std::string_view a, std::string_view b)
    {
        const auto low = [](char c) { return c >= 'A' && c <= 'Z' ? static_cast<char>(c - 'A' + 'a') : c; };
        if (a.size() != b.size())
            return false;
        for (std::size_t i = 0; i < a.size(); ++i)
            if (low(a[i]) != low(b[i]))
                return false;
        return true;
    }

    /// The size told for this effect of this worn item; none when nothing was told or it is outside `min` to `max`.
    inline std::optional<float> wornRoll(
        const std::vector<WornRoll>& told, int slot, std::string_view item, int effect, float min, float max)
    {
        for (const WornRoll& r : told)
            if (r.mSlot == slot && r.mEffect == effect && sameId(r.mItem, item))
                return r.mSize >= min && r.mSize <= max ? std::optional<float>(r.mSize) : std::nullopt;
        return std::nullopt;
    }
}

#endif
