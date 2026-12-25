// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_CHASERANGE_H
#define OPENMW_MWMP_CHASERANGE_H

// OT3-1063 finding 805: HOW FAR A CHASE GOES OUTDOORS, pure (no engine headers), so the host compiler
// tests it (server/test/chaserange.test.ts). In the single-player game an actor farther from the player
// than `range` ([Game] actors processing range) is not run, so a chase stops there by itself. On the
// sim peer a friend who stays near keeps the actor running, and it ran after a player who had Recalled
// until the loaded cells ended. The slack keeps a thief on the edge from being dropped and picked
// again every frame.
namespace MWMP
{
    constexpr float kChaseSlack = 1.1f;

    inline bool chasePicks(float distSqr, float range)
    {
        return distSqr <= range * range;
    }

    inline bool chaseLost(float distSqr, float range)
    {
        return !chasePicks(distSqr, range * kChaseSlack);
    }
}

#endif
