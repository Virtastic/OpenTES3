// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_ASKEDFOR_H
#define OPENMW_MWMP_ASKEDFOR_H

#include <algorithm>
#include <string_view>

// Finding 2350: "HERE, TAKE MINE TOO". These five things are asked for by a line that wants exactly so many: the original has one player and one set.
// Two friends on one errand find two, and with the friend's added to one's own nobody asks any more. Pure (no engine headers), so the host compiler
// tests it (server/test/askedfor2350.test.ts, which also holds the table against the retail files).
//
// Only a surplus is left out of the count: nothing any line asks of these things is more than the number here. The miner's picks of CO_3a are
// no such case, they have a line for each number.

namespace MWMP
{
    struct AskedFor
    {
        std::string_view mId; // lower case
        int mCount;
    };
    inline constexpr AskedFor sAskedFor[] = {
        { "exquisite_shirt_01_rasha", 5 }, // MV_TraderLate 100
        { "ingred_guar_hide_girith", 10 }, // MV_OutcastAshlanders 100
        { "ingred_innocent_heart", 1 }, // BM_WolfGiver 100
        { "bk_playscript", 1 }, // MS_Performers 10
        { "bk_bm_stockcert", 1 }, // Raven Rock's stock certificate
    };

    /// How many of `id` a dialogue line counts in the player's pack, of `count` that are there.
    inline int countedByLine(std::string_view id, int count)
    {
        const auto lower = [](char c) { return c >= 'A' && c <= 'Z' ? static_cast<char>(c - 'A' + 'a') : c; };
        for (const AskedFor& a : sAskedFor)
            if (count > a.mCount && id.size() == a.mId.size()
                && std::equal(id.begin(), id.end(), a.mId.begin(), [&](char l, char r) { return lower(l) == r; }))
                return a.mCount;
        return count;
    }
}

#endif
