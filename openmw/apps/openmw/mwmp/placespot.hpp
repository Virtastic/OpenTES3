// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_PLACESPOT_H
#define OPENMW_MWMP_PLACESPOT_H

// OT3-1063 finding 518: WHERE AN ACTOR PLACED BESIDE SOMEBODY STANDS (PlaceAtPC, PlaceAtMe, a rest
// ambush, a summon). World::safePlaceObject tries the wanted direction, then the other three, and takes
// the first with no wall between the spot and who it is beside. A multiplayer client does not place the
// actor, it names the spot and the sim peer builds the body there, and it used to name the wanted
// direction untested. Beside the beds of the game that is behind a wall or furniture at 5401 of 8969
// spots, and at 2573 there is no floor below at all: the Dark Brotherhood's assassin fell for ever.
//
// Header only and engine free: `wall(from, to)` is the caller's ray (server/test/placespot.test.ts).

#include <cmath>
#include <initializer_list>

namespace MWMP
{
    struct SpotPoint
    {
        float x = 0.f, y = 0.f, z = 0.f;
    };

    /// Directions as in the script commands: 0 in front, 1 behind, 2 left, 3 right.
    /// `comeNearer`: with a wall in all four directions OpenMW takes the last one it tried, behind its wall.
    /// In multiplayer the actor comes nearer instead (half the distance, a quarter, the spot itself).
    template <class Wall>
    SpotPoint actorSpotBeside(
        const SpotPoint& of, float yaw, int direction, float distance, Wall&& wall, bool comeNearer)
    {
        const float fx = std::sin(yaw), fy = std::cos(yaw);
        const SpotPoint chest{ of.x, of.y, of.z + 20.f };
        SpotPoint at;
        for (const float share : { 1.f, 0.5f, 0.25f })
        {
            for (const int turn : { 0, 3, 2, 1 })
            {
                const int d = (direction + turn) % 4;
                const float reach = (d == 0 || d == 3 ? distance : -distance) * share;
                // A little up, for slopes: whoever places the body snaps it down to the floor.
                at = d < 2 ? SpotPoint{ of.x + fx * reach, of.y + fy * reach, of.z + 30.f }
                           : SpotPoint{ of.x + fy * reach, of.y - fx * reach, of.z + 30.f };
                if (!wall(at, chest))
                    return at;
            }
            if (!comeNearer)
                return at;
        }
        return { of.x, of.y, of.z + 30.f };
    }
}

#endif
