// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_NEARESTMARKER_H
#define OPENMW_MWMP_NEARESTMARKER_H

// Finding 930 (OT3-2301): WHERE AN INTERVENTION LANDS, FROM THE PLAYER OUTWARDS. The nearest marker was found by listing
// the references of every exterior cell (1559 in retail) in the frame of the cast. The rule is "the smallest square
// around the player, ties going SW -> SE -> NE -> NW -> SW along its edge", so the cells are looked at in
// that order and the first marker is the answer: 152 cells in the median, and the search can stop (Marker::Later)
// and be asked again: what is listed stays listed. Pure, so the host compiler tests it against the old search
// (server/test/idleaheadrules.test.ts).
#include <optional>
#include <utility>

namespace MWMP
{
    enum class Marker
    {
        None,
        Here,
        Later // no time left to look
    };

    struct MarkerSearch
    {
        std::optional<std::pair<int, int>> mCell;
        bool mUnfinished = false;
    };

    /// look(x, y) says whether the exterior cell has the marker.
    template <class Look>
    MarkerSearch nearestMarker(int centreX, int centreY, int maxRing, Look&& look)
    {
        MarkerSearch result;
        const auto ends = [&](int dx, int dy) {
            const Marker m = look(centreX + dx, centreY + dy);
            if (m == Marker::Here)
                result.mCell.emplace(centreX + dx, centreY + dy);
            result.mUnfinished = m == Marker::Later;
            return m != Marker::None;
        };
        if (ends(0, 0))
            return result;
        for (int r = 1; r <= maxRing; ++r)
        {
            for (int x = -r; x <= r; ++x) // south, with both corners
                if (ends(x, -r))
                    return result;
            for (int y = -r + 1; y <= r; ++y) // east, with the north corner
                if (ends(r, y))
                    return result;
            for (int x = r - 1; x >= -r; --x) // north, with the west corner
                if (ends(x, r))
                    return result;
            for (int y = r - 1; y > -r; --y) // west
                if (ends(-r, y))
                    return result;
        }
        return result;
    }
}

#endif
