// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_ROOMEXIT_H
#define OPENMW_MWMP_ROOMEXIT_H

#include <cstddef>
#include <vector>

// OT3-1063 finding 813: A SCRIPT DOES NOT TAKE THE LAST WAY OUT OF THE ROOM THE PLAYER STANDS IN, pure (no
// engine headers), so the host compiler tests it (server/test/roomexits.test.ts). In Raven Rock the inside
// of a door shows from a stage of the character's own colony on. Alone nobody is in there before it stands;
// a friend's invitation or a party's Follow brings a player in at any stage, and their own script then hid
// the only door. The doors a script hides in the retail rooms are Raven Rock's five; none is hidden to
// keep the player in.
namespace MWMP
{
    /// A door of the room that leads somewhere.
    struct RoomDoor
    {
        bool mOutside; // straight into the open: another room may lead nowhere (the mine)
        bool mShows; // in the character's own world (viewhold.hpp), whoever's world is on the screen
    };

    /// Hiding `which` would leave the room without a door to the outside.
    inline bool lastWayOut(const std::vector<RoomDoor>& doors, std::size_t which)
    {
        if (which >= doors.size() || !doors[which].mOutside || !doors[which].mShows)
            return false;
        for (std::size_t i = 0; i < doors.size(); ++i)
            if (i != which && doors[i].mOutside && doors[i].mShows)
                return false;
        return true;
    }
}

#endif
