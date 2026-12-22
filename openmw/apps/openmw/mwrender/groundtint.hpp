// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2070: the land's vertex colour (LAND VCLR, the baked shade the terrain is multiplied by) under a
// clump of grass, packed into one float. Header-only and std-only, so a host test compiles it
// (server/test/grasstint.test.ts).
#ifndef OPENMW_MWRENDER_GROUNDTINT_H
#define OPENMW_MWRENDER_GROUNDTINT_H

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <span>

namespace MWRender::GroundTint
{
    /// r, g, b (0..255) as one whole number: a float holds 24 bits exactly. groundcover.vert unpacks it.
    inline float pack(const std::array<float, 3>& rgb)
    {
        float out = 0.f;
        for (float c : rgb)
            out = out * 256.f + std::floor(std::clamp(c, 0.f, 255.f) + 0.5f);
        return out;
    }

    constexpr float sWhite = 16777215.f; // no tint

    /// The land colour at (u, v) in 0..1 across a cell, between its four nearest vertices as the terrain mesh
    /// blends them. colours: row (y) major, three bytes a vertex, landSize x landSize vertices. White without data.
    inline float at(std::span<const std::uint8_t> colours, int landSize, float u, float v)
    {
        if (landSize < 2 || colours.size() < static_cast<std::size_t>(landSize) * landSize * 3)
            return sWhite;
        const float fx = std::clamp(u, 0.f, 1.f) * (landSize - 1);
        const float fy = std::clamp(v, 0.f, 1.f) * (landSize - 1);
        const int x = std::min(static_cast<int>(fx), landSize - 2);
        const int y = std::min(static_cast<int>(fy), landSize - 2);
        const float tx = fx - x;
        const float ty = fy - y;
        std::array<float, 3> rgb{};
        for (int c = 0; c < 3; ++c)
        {
            auto vertex = [&](int px, int py) {
                return static_cast<float>(colours[(static_cast<std::size_t>(py) * landSize + px) * 3 + c]);
            };
            rgb[c] = (vertex(x, y) * (1.f - tx) + vertex(x + 1, y) * tx) * (1.f - ty)
                + (vertex(x, y + 1) * (1.f - tx) + vertex(x + 1, y + 1) * tx) * ty;
        }
        return pack(rgb);
    }
}

#endif
