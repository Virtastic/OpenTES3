// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WHITEWATER_H
#define OPENMW_COMPONENTS_SCENEUTIL_WHITEWATER_H

#include <string_view>

/// OT3-1264 (WF4), [Shaders] web white water: which textures are falling or foaming water, for objects.frag's `whiteWater`
/// (lib/material/whitewater.glsl). Not in materials.yaml: a change there makes every player's browser paint its generated
/// normal maps again. No OSG and no GL: the host test (server/test/whitewater.test.ts) compiles this header.
namespace SceneUtil::WhiteWater
{
    /// The material of water where it is one of them (pbrlite.glsl matF0, matParams): a dim, fairly sharp highlight.
    constexpr float sReflectance = 0.02f;
    constexpr float sRoughness = 0.35f;

    /// By the texture's name without folder and extension, lower case (Resource::MaterialTable::baseName).
    inline float amount(std::string_view name)
    {
        // The two sheets of all five waterfalls of the game. The spray and the fountain are particles, lit per vertex.
        if (name == "tx_waterfall_01" || name == "tx_waterfall_02")
            return 1.f;
        // The pools round Vivec's palace: they lie flat, and only the light in them is wanted.
        if (name == "tx_v_water_01")
            return 0.5f;
        return 0.f;
    }
}

#endif
