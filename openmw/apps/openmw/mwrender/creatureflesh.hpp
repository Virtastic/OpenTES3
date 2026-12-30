// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_CREATUREFLESH_H
#define OPENMW_MWRENDER_CREATUREFLESH_H

#include <algorithm>
#include <array>
#include <string_view>

#include <components/esm3/loadcrea.hpp>

namespace MWRender
{
    /// OT3-3693: models of metal, stone, fire, ice, bone and mist. The files give some of their creatures red blood (blood type 0),
    /// which was the only thing asked before they got the soft light for skin. Names as in the MODL record, lower case, '/'.
    inline constexpr std::array<std::string_view, 10> sFleshlessModels = { "r/ancestorghost.nif", "r/atronach_fire.nif",
        "r/atronach_frost.nif", "r/atronach_storm.nif", "r/g_centurionspider.nif", "r/golden saint.nif", "r/skeleton.nif",
        "r/sphere_centurions.nif", "r/steam_centurions.nif", "r/undeadwolf_2.nif" };

    inline bool isFleshless(std::string_view model)
    {
        return std::find(sFleshlessModels.begin(), sFleshlessModels.end(), model) != sFleshlessModels.end();
    }

    /// OT3-1065 C1: creatures of flesh get a softer skin term: red blood, and a body that is not one of the above.
    inline bool hasFlesh(const ESM::Creature& creature)
    {
        return creature.mBloodType == 0 && !isFleshless(creature.mModel.getNormalized().value());
    }
}

#endif
