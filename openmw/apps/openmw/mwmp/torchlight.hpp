// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWMP_TORCHLIGHT_H
#define OPENMW_MWMP_TORCHLIGHT_H

namespace MWMP
{
    // OT3-2669. Whether people light the torch they carry. The original asks once, about the place the
    // player is in, and everybody near is in it too. The sim peer has people in every place at once and its own
    // player stands outdoors at one spot: it lit torches in bright houses at night (170 people live in one), left
    // the dark caves dark by day, and rain at that spot put out every torch in the world. The peer asks this for
    // each person by the cell they are in; its answer reaches the screens as worn equipment.

    /// Outdoors: at night, unless it rains or snows.
    inline bool torchesOutdoors(bool dark, bool precipitation)
    {
        return dark && !precipitation;
    }

    /// Indoors: a room as dark as this, at any hour; not where one may not rest (a shop, a home, a street).
    inline bool torchesIndoors(bool mayRest, int ambientRed, int ambientGreen, int ambientBlue)
    {
        return mayRest && ambientRed + ambientGreen + ambientBlue <= 201;
    }
}

#endif
