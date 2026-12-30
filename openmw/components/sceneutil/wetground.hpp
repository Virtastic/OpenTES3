// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WETGROUND_H
#define OPENMW_COMPONENTS_SCENEUTIL_WETGROUND_H

#include <algorithm>
#include <cmath>
#include <cstdint>

// OT3-1238: the map of roofs that keeps the ground under them dry (mwrender/raincover.cpp, lib/material/wet.glsl). This is
// the part of OT3-1250's wet ground (branch ot3-fan-b6-weather) that concerns roofs, name for name: at that merge take the
// branch's three files whole, they hold all of this.
namespace SceneUtil::WetGround
{
    /// The roofs around the camera: a square of points in the world, each with the height of whatever stands over the
    /// ground there. A point keeps its place in the picture as long as it is near (its index wraps around), so nothing
    /// shifts when the player walks.
    constexpr int sCoverSize = 128;
    constexpr float sCoverStep = 64.f;
    /// 16 bits a height, a unit each; 0 is open sky.
    constexpr float sCoverLowest = 8192.f;

    inline std::uint16_t coverCode(float height)
    {
        return static_cast<std::uint16_t>(std::clamp(std::lround(height + sCoverLowest), 1L, 65535L));
    }

    inline int coverIndex(int point)
    {
        return ((point % sCoverSize) + sCoverSize) % sCoverSize;
    }
}

#endif
