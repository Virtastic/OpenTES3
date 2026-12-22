// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_ONEWAYROOM_H
#define OPENMW_MWMP_ONEWAYROOM_H

#include <cstddef>
#include <string_view>

// OT3-1063 finding 808: WHERE A TELEPORT SPELL WOULD END A QUEST FOR GOOD, pure (no engine headers), so
// the host compiler tests it (server/test/onewayroom.test.ts). A script puts the character into Hircine's
// maze once and no door leads in (server/src/core/questplace.ts). BloodmoonMain turns teleporting off
// there once, on the way in; TribunalMain turns it on again every frame anywhere but in Sotha Sil. With
// both installed a Recall left the hunt open and out of reach, and online there is no save to load.
// Sotha Sil needs no rule: TribunalMain keeps it off there itself.
namespace MWMP
{
    /// `cell`: the cell's name. The ice outside carries the maze's name too, hence `interior`.
    inline bool teleportStaysOff(std::string_view cell, bool interior)
    {
        constexpr std::string_view maze = "solstheim, mortrag glacier";
        if (!interior || cell.size() < maze.size())
            return false;
        for (std::size_t i = 0; i < maze.size(); ++i)
        {
            const char c = cell[i];
            if ((c >= 'A' && c <= 'Z' ? static_cast<char>(c - 'A' + 'a') : c) != maze[i])
                return false;
        }
        return true;
    }
}

#endif
