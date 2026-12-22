// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_CLIENTNAVMESH_H
#define OPENMW_MWMP_CLIENTNAVMESH_H

// WHO PLANS PATHS IN THIS PROCESS (finding 1040), pure (no engine headers), so the host compiler tests
// it (server/test/clientnavmesh.test.ts).
//
// A navigation mesh is for actors that walk by themselves. In a browser that is online nobody does: the
// sim peer moves every NPC and creature and the browser shows where they are. Yet the browser built the
// mesh of the ground around the player for every body size it met, on a thread of its own, and kept the
// tiles of the places left behind up to a cache of 256 MB.
//
// The one exception is character creation: the prison ship and the census office are played by the
// browser itself (scripts/mp/shared.lua isChargenCell, server/src/core/movement.ts), and the guards
// there lead the player by the mesh. Single player and the sim peer plan paths everywhere.
#include <cctype>
#include <cstddef>
#include <string_view>

namespace MWMP
{
    inline bool sameName(std::string_view a, std::string_view b)
    {
        if (a.size() != b.size())
            return false;
        for (std::size_t i = 0; i < a.size(); ++i)
            if (std::tolower(static_cast<unsigned char>(a[i])) != std::tolower(static_cast<unsigned char>(b[i])))
                return false;
        return true;
    }

    /// The C++ twin of shared.isChargenCell: exact names (a substring took other census offices with it).
    inline bool isChargenCell(std::string_view name)
    {
        return sameName(name, "seyda neen, census and excise office") || sameName(name, "imperial prison ship");
    }

    /// Whether actors plan paths in the place about to be loaded. `client`: a browser that is online.
    inline bool plansPaths(bool client, bool exterior, std::string_view cellName)
    {
        return !client || (!exterior && isChargenCell(cellName));
    }
}

#endif
