// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_PAGINGSIZE_H
#define OPENMW_MWRENDER_PAGINGSIZE_H

#include <algorithm>

// OT3-3718: FROM WHERE A FAR PIECE JUDGES WHAT IS TOO SMALL TO DRAW.
//
// A far piece of the world is built once, when it comes into view, and kept while the player walks up to it. What was too
// small from there stays left out, and is there in one frame when finer pieces, or the live cells, take its place: at worst 18
// pixels high on high, 29 on medium (1,080 lines). Judged by the nearest place the piece is still seen from, nothing that
// comes for its size is higher than 2 x min size x 935 pixels: 6 on high, 9 on medium. All by calculation. Two kinds are left
// out whatever their size (typeFilter) and still come at once: containers, the plants one can pick among them, in pieces of
// two cells and more (on high at 20,480 units), and lanterns without [Terrain] object paging lamps. Posts are statics.
namespace MWRender
{
    /// The nearest a far piece of `size` cells is still drawn at: where the quad tree (DefaultLodCallback) takes finer pieces, or
    /// where the live cells begin, 1024 units short of a cell away (Scene::getNewGridCenter).
    inline float nearestUse(float size, float cellSize, float lodFactor)
    {
        return std::max(cellSize - 1024.f, size * cellSize * lodFactor);
    }

    /// The distance squared at which a thing's size is judged; `nearest` 0 = where the player stands, as before.
    inline float judgedFromSqr(float distanceSqr, float nearest)
    {
        return nearest > 0.f ? std::min(distanceSqr, nearest * nearest) : distanceSqr;
    }
}

#endif
