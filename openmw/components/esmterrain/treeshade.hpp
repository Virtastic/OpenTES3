// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1275 (?treeshade=1): the round shade painted into the land's vertex colours (LAND VCLR) under most trees,
// told apart from the rest of the paint. It is what a crown takes of the SKY, so it must not darken ground the sun
// shines on, beside the tree's real shadow. The colour's fourth number carries it: 255 = open sky; colour x that
// number is the paint of the game's file again. Header-only and std-only, so a host test compiles it
// (server/test/treeshade1275.test.ts).
#ifndef OPENMW_COMPONENTS_ESMTERRAIN_TREESHADE_H
#define OPENMW_COMPONENTS_ESMTERRAIN_TREESHADE_H

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string>
#include <string_view>

namespace ESMTerrain::TreeShade
{
    constexpr int sSteps = 64; // vertex steps along a cell; the last row belongs to the next cell
    constexpr float sStep = 128.f; // world units between two vertices
    // Measured round 1,461 trees that stand alone (docs/graphics-overhaul/archive/terrain-vertex-colour-baked-shade.md):
    // brightness 0.42 at the trunk, 0.46 at 128 units, 0.66 at 256, 0.81 at 384. Times the tree's own scale.
    constexpr float sWhole = 256.f; // to here all of the dip is shade
    constexpr float sRing = 384.f; // from here on none; the ground the shade is measured against
    constexpr float sLeastDip = 0.1f; // 30 of 100 trees have no shade painted: they and their dirt stay
    constexpr float sDarkest = 0.25f;

    /// Global vertex steps: 64 a cell, x east, y north.
    struct Tree
    {
        float mX;
        float mY;
        float mScale;
    };

    struct Paint
    {
        float mLuma = 1.f;
        bool mLand = false; // land above the water
    };

    /// One cell's shade, row (y) major. 255 = open sky.
    using Shade = std::array<std::uint8_t, sSteps * sSteps>;

    /// Whether this model has a crown over the ground: the trees and the emperor parasols, not stumps and branches.
    inline bool isTree(std::string_view model)
    {
        if (const std::size_t slash = model.find_last_of("\\/"); slash != std::string_view::npos)
            model.remove_prefix(slash + 1);
        std::string name(model);
        for (char& c : name)
            if (c >= 'A' && c <= 'Z')
                c = static_cast<char>(c - 'A' + 'a');
        const auto has = [&](std::string_view part) { return name.find(part) != std::string::npos; };
        return name.starts_with("flora_") && (has("tree") || has("parasol")) && !has("stump") && !has("branch");
    }

    inline float luma(std::uint8_t r, std::uint8_t g, std::uint8_t b)
    {
        return (0.2126f * r + 0.7152f * g + 0.0722f * b) / 255.f;
    }

    /// The paint between four vertices. paintAt(x, y) answers for global vertex steps.
    template <class PaintAt>
    Paint between(float x, float y, PaintAt&& paintAt)
    {
        const int x0 = static_cast<int>(std::floor(x));
        const int y0 = static_cast<int>(std::floor(y));
        const float tx = x - x0;
        const float ty = y - y0;
        const Paint a = paintAt(x0, y0);
        const Paint b = paintAt(x0 + 1, y0);
        const Paint c = paintAt(x0, y0 + 1);
        const Paint d = paintAt(x0 + 1, y0 + 1);
        return { (a.mLuma * (1.f - tx) + b.mLuma * tx) * (1.f - ty) + (c.mLuma * (1.f - tx) + d.mLuma * tx) * ty,
            a.mLand && b.mLand && c.mLand && d.mLand };
    }

    /// The brightness of the ground round the tree, or 0 where no shade is painted under it.
    template <class PaintAt>
    float ringOf(const Tree& tree, PaintAt&& paintAt)
    {
        const Paint trunk = between(tree.mX, tree.mY, paintAt);
        if (!trunk.mLand)
            return 0.f;
        constexpr float d = 0.70710678f;
        constexpr float directions[8][2]
            = { { 1, 0 }, { d, d }, { 0, 1 }, { -d, d }, { -1, 0 }, { -d, -d }, { 0, -1 }, { d, -d } };
        const float radius = sRing / sStep * tree.mScale;
        float sum = 0.f;
        int count = 0;
        for (const auto& direction : directions)
        {
            const Paint paint = between(tree.mX + direction[0] * radius, tree.mY + direction[1] * radius, paintAt);
            if (!paint.mLand)
                continue;
            sum += paint.mLuma;
            ++count;
        }
        if (count < 6) // on a shore: what lies under water is not painted
            return 0.f;
        const float ring = sum / count;
        return ring - trunk.mLuma >= sLeastDip ? ring : 0.f;
    }

    /// The shade of one cell. `trees` holds those of the cells around it too, so both sides of a border agree.
    template <class PaintAt>
    Shade build(int cellX, int cellY, std::span<const Tree> trees, PaintAt&& paintAt)
    {
        std::array<float, sSteps * sSteps> open;
        open.fill(1.f);
        const int west = cellX * sSteps;
        const int south = cellY * sSteps;
        for (const Tree& tree : trees)
        {
            const float reach = sRing / sStep * tree.mScale;
            const int x0 = std::max(west, static_cast<int>(std::ceil(tree.mX - reach)));
            const int x1 = std::min(west + sSteps - 1, static_cast<int>(std::floor(tree.mX + reach)));
            const int y0 = std::max(south, static_cast<int>(std::ceil(tree.mY - reach)));
            const int y1 = std::min(south + sSteps - 1, static_cast<int>(std::floor(tree.mY + reach)));
            if (x0 > x1 || y0 > y1)
                continue;
            const float ring = ringOf(tree, paintAt);
            if (ring <= 0.f)
                continue;
            const float whole = sWhole / sStep * tree.mScale;
            for (int y = y0; y <= y1; ++y)
                for (int x = x0; x <= x1; ++x)
                {
                    const float t = std::clamp((std::hypot(x - tree.mX, y - tree.mY) - whole) / (reach - whole), 0.f, 1.f);
                    const float share = 1.f - t * t * (3.f - 2.f * t);
                    const float left = std::min(paintAt(x, y).mLuma / ring, 1.f);
                    float& here = open[static_cast<std::size_t>((y - south) * sSteps + (x - west))];
                    here = std::min(here, std::max(1.f - (1.f - left) * share, sDarkest));
                }
        }
        Shade out;
        for (std::size_t i = 0; i < out.size(); ++i)
            out[i] = static_cast<std::uint8_t>(std::lround(open[i] * 255.f));
        return out;
    }

    /// Takes the shade out of a vertex colour and writes it into the fourth number. No channel would go over 255: where
    /// one would, less is taken out, so that colour x fourth number stays the file's paint (to half a step of 255).
    inline void split(std::uint8_t& r, std::uint8_t& g, std::uint8_t& b, std::uint8_t& a, std::uint8_t shade)
    {
        const int part = std::max({ static_cast<int>(shade), static_cast<int>(r), static_cast<int>(g), static_cast<int>(b) });
        if (part >= 255)
            return;
        for (std::uint8_t* c : { &r, &g, &b })
            *c = static_cast<std::uint8_t>((*c * 255 + part / 2) / part);
        a = static_cast<std::uint8_t>(part);
    }
}

#endif
