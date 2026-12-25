// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_BOOTROOM_H
#define OPENMW_MWMP_BOOTROOM_H

#include <string_view>

namespace MWMP
{
    // WHERE A RETURNING CHARACTER WAITS FOR THE SERVER'S RECORD (OT3-2220, finding 924), behind the loading screen.
    //
    // They used to wait at the game's default start, the middle of cell 0,0: 28 cells at the default viewing
    // distance, 81 pieces of 2 MB, read one after another with the page frozen, and nobody ever saw the place.
    // This room is a hull, three pieces of furniture and a door: no actor, no script, no water, and a door leads
    // into it, so there is a spot with a floor. bootroom.lua knows it by its cell key; returningstart.test.ts
    // checks both against the retail files, and the page's list of its pieces.
    inline constexpr std::string_view kBootRoom = "Unknown Shipwreck, Cabin";
}

#endif
