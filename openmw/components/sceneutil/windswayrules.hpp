// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1253: which models bend in the wind and by how much. Header-only and std-only, so a host test
// compiles it (server/test/windsway.test.ts).
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WINDSWAYRULES_H
#define OPENMW_COMPONENTS_SCENEUTIL_WINDSWAYRULES_H

#include <algorithm>
#include <string_view>

namespace SceneUtil::WindSway
{
    /// How far the top of a plant of this height moves, in units, in the strongest wind is about one and a
    /// half times this. 0: the model stands still (no plant, or one that does not bend: mushrooms, stumps,
    /// logs, roots, lichen, lily pads, and hanging moss and vines, which are held at the top).
    /// model: the normalized path, "meshes/f/flora_tree_ai_01.nif".
    inline float amplitude(std::string_view model, float height)
    {
        const std::size_t slash = model.find_last_of("/\\");
        std::string_view name = slash == std::string_view::npos ? model : model.substr(slash + 1);
        if (!name.starts_with("flora_") || height <= 0.f)
            return 0.f;
        name.remove_prefix(6);
        const auto has = [&](std::string_view part) { return name.find(part) != std::string_view::npos; };
        for (std::string_view still : { "stump", "log", "root", "branch", "mushroom", "parasol", "knee", "shelffungus",
                 "lilypad", "podbud", "corkbulb", "lichen", "moss", "vine", "ivy", "muckpod", "muckspunge", "yam" })
            if (has(still))
                return 0.f;
        if (has("ashtree") || has("treedead") || has("trama"))
            return std::min(height * 0.006f, 6.f); // dead wood and thorn: stiff
        if (has("tree"))
            return std::min(height * 0.012f, 14.f);
        return std::min(height * 0.07f, 7.f); // grass, ferns, shrubs, flowers, reeds, kelp
    }

    /// The share of the amplitude at a height above the plant's foot: none there, all of it at the top.
    inline float weight(float aboveFoot, float height)
    {
        const float t = std::clamp(aboveFoot / height, 0.f, 1.f);
        return t * t;
    }
}

#endif
