// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_NAMEDBODY_H
#define OPENMW_MWMP_NAMEDBODY_H

#include <cstddef>
#include <cstdlib>
#include <optional>

namespace MWMP
{
    /** Finding 1449: WHICH BODY A NAME MEANS TO WHOEVER LOOKS FOR IT (sim peer). `GetDetected "x"`, `GetLOS "x"` and `StartCombat "x"`
     *  took the first body with that record in the loaded cells: the one of the game files, which may be hidden, or stand
     *  outside while somebody's own copy of it is in this room (Larienna Macrina and the centurions of Nchurdamz). */
    struct BodyPlace
    {
        bool mShown = false; // switched on, alive, and in a phase the asker can see
        bool mExterior = false;
        const void* mCell = nullptr;
        int mGridX = 0;
        int mGridY = 0;
        float mDistance2 = 0; // to the asker
    };

    /** In the asker's room, or outdoors in its cell or one beside it. */
    inline bool nearAsker(const BodyPlace& body, const BodyPlace& asker)
    {
        if (body.mExterior != asker.mExterior)
            return false;
        if (!body.mExterior)
            return body.mCell == asker.mCell;
        return std::abs(body.mGridX - asker.mGridX) <= 1 && std::abs(body.mGridY - asker.mGridY) <= 1;
    }

    /** The place in `others` (the copies of that person) of the body to take in place of `found`: only when `found` is hidden or
     *  somewhere else, then the nearest that is here. Nothing: `found`, as before. */
    template <class Places>
    std::optional<std::size_t> bodyInstead(const BodyPlace& found, const Places& others, const BodyPlace& asker)
    {
        if (found.mShown && nearAsker(found, asker))
            return std::nullopt;
        std::optional<std::size_t> best;
        for (std::size_t i = 0; i < others.size(); ++i)
            if (others[i].mShown && nearAsker(others[i], asker)
                && (!best || others[i].mDistance2 < others[*best].mDistance2))
                best = i;
        return best;
    }
}

#endif
