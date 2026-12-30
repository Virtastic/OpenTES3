// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3651: which plants get the soft rim of their leaves back, and how much of it at which distance (softrim.hpp).
// Header-only and std-only, so a host test compiles it (server/test/softrim3651.test.ts).
#ifndef OPENMW_COMPONENTS_SCENEUTIL_SOFTRIMRULES_H
#define OPENMW_COMPONENTS_SCENEUTIL_SOFTRIMRULES_H

#include <algorithm>
#include <string_view>

namespace SceneUtil::SoftRims
{
    /// Units. Nearer than this the whole rim is drawn; from there it grows thinner, and at the reach it is gone.
    constexpr float sWhole = 1536.f;
    constexpr float sReach = 2048.f;
    /// In so many steps, so that all plants of one texture at one distance share their state.
    constexpr int sSteps = 8;
    /// What is fainter than this nobody sees; it is not lit either.
    constexpr float sFaintest = 4.f / 255.f;

    /// 0: the whole rim; -1: none.
    inline int step(float distance)
    {
        if (!(distance < sReach))
            return -1;
        if (distance <= sWhole)
            return 0;
        return std::min(1 + static_cast<int>((distance - sWhole) / (sReach - sWhole) * (sSteps - 1)), sSteps - 1);
    }

    /// The alpha from which the rim is drawn in a step. `cut` is the alpha from which the leaf itself is drawn.
    inline float threshold(int step, float cut)
    {
        const float faintest = std::min(sFaintest, cut);
        return faintest + (cut - faintest) * static_cast<float>(step) / static_cast<float>(sSteps);
    }

    /// `model`: the normalized path, "meshes/f/flora_tree_ai_01.nif".
    inline bool isPlant(std::string_view model)
    {
        const std::size_t slash = model.find_last_of("/\\");
        return (slash == std::string_view::npos ? model : model.substr(slash + 1)).starts_with("flora_");
    }
}

#endif
