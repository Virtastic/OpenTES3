// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_WALLEDWAY_H
#define OPENMW_MWMP_WALLEDWAY_H

#include <cmath>

// A PATH GRID ON THE OTHER SIDE OF A WALL (finding 3856), pure (no engine headers), so the host compiler tests it
// (server/test/walledway3856.test.ts).
//
// In a room the sim peer only holds, people walk by the room's own path grid (navrooms.hpp). The nearest point of it
// may lie behind a wall, and nothing asks: Ignatius Flaccus's fighting robots stand behind a force field, all 27 points
// lie before it, and both walked against the field for as long as anybody watched. Where the first leg of such a way
// runs into a wall and the way straight to the end is free, the end is walked to.
namespace MWMP::WalledWay
{
    struct Point
    {
        float x, y, z;
    };

    /// Above a step (what is lower is walked over) and at the chest: a wall stands in both, a table only in the first.
    constexpr float sLow = 40.f;
    constexpr float sHigh = 80.f;

    /// `clear(a, b, doors)`: nothing solid between the two points; with `doors`, no door either. Asked once on a way
    /// that is good, up to eight times on one that is not.
    template <class Clear>
    bool straightOn(const Point& from, const Point& first, const Point& to, float halfWidth, Clear&& clear)
    {
        const auto up = [](const Point& p, float h) { return Point{ p.x, p.y, p.z + h }; };
        for (const float h : { sLow, sHigh })
            if (clear(up(from, h), up(first, h), false))
                return false;

        const float dx = to.x - from.x, dy = to.y - from.y;
        const float length = std::sqrt(dx * dx + dy * dy);
        if (!(length > 1.f))
            return false;
        // Half of the half width: who stands against a wall slides along it, and must not be told it is in the way.
        const float side = halfWidth * 0.5f / length;
        for (const float s : { 0.f, side, -side })
            for (const float h : { sLow, sHigh })
            {
                const float ox = -dy * s, oy = dx * s;
                if (!clear(Point{ from.x + ox, from.y + oy, from.z + h }, Point{ to.x + ox, to.y + oy, to.z + h }, true))
                    return false;
            }
        return true;
    }
}

#endif
