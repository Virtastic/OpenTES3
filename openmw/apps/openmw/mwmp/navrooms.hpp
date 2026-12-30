// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_NAVROOMS_H
#define OPENMW_MWMP_NAVROOMS_H

#include <optional>

// WHICH PLACES ARE IN THE NAVMESH (finding 1751), pure (no engine headers), so the host compiler tests it
// (server/test/simtileshare.test.ts).
//
// The sim peer holds every interior somebody is in at once, one through the other and through the middle of the
// island, because the game builds them all round the same point. The physics keeps them apart by room; the navmesh
// has no rooms. A held room's walls and grid went into the outdoor mesh, and the water of a room is a plane without
// an end there: while somebody was in a cave with water, every outdoor tile was built again with that water in it.
//
// So the mesh holds the outdoors and the one room the peer's own body is in (it loads that one alone). In the
// others people walk by the room's own path grid, as Morrowind itself has them do, and straight where it has none.
namespace MWMP
{
    /// The room the peer's own body is in, null while it is outdoors. Only compared, never followed.
    inline const void*& navigatedRoom()
    {
        static const void* sRoom = nullptr;
        return sRoom;
    }

    inline bool inNavmesh(bool simPeer, bool exterior, const void* cell)
    {
        return !simPeer || exterior || cell == navigatedRoom();
    }

    /// The navigator keeps one mesh of the outdoors for every size of body it has in its count (finding 2570). `counted`
    /// is the size this body is in the count with, `wanted` the one it should be: none in a room that is not in the
    /// mesh. What goes out is what was put in: asked anew, the size is another one once the body has changed places.
    /// False when the navigator does not take that size.
    template <class Navigator, class Bounds>
    bool countAgent(Navigator& navigator, std::optional<Bounds>& counted, const std::optional<Bounds>& wanted)
    {
        if (counted == wanted)
            return true;
        if (counted)
            navigator.removeAgent(*counted);
        counted.reset();
        if (!wanted)
            return true;
        if (!navigator.addAgent(*wanted))
            return false;
        counted = wanted;
        return true;
    }
}

#endif
