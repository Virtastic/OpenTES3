// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_GRIDLOADCELLS_H
#define OPENMW_MWMP_GRIDLOADCELLS_H

// THE EXTERIOR CELLS ONE GRID LOAD READS (OT3-762), pure (no engine headers), so the host compiler
// tests it (server/test/gridloadcells.test.ts). Scene::prefetchGridArea names their files to the page.
//
// The grid around the centre is read in full. With distant terrain on, the same blocking load
// (preloadTerrain(sync) in changeCellGrid) also reads the ground textures and the paged models
// (statics, activators, doors, containers) of every cell the terrain's quadtree takes.
//
// Finding 661: THAT IS MORE THAN THE CELLS WITHIN THE VIEWING DISTANCE, which is what used to be named.
//  - The renderer gives the terrain the viewing distance over cos(fov/2)
//    (RenderingManager::getTerrainViewDistance), a quarter more at the page's field of view.
//  - The quadtree takes whole nodes. One of 2x2 or 4x4 cells is read entirely when any part of it is
//    in reach. Terrain::QuadTreeWorld's DefaultLodCallback decides that; takeNodes below is the same
//    rule on the same tree, and the test pins the lines it copies.
// Leaving the prison ship at 16384 units reads 32 cells; 20 were named, and what only the other 12
// use was one blocking read after another.
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <set>
#include <utility>
#include <vector>

namespace MWMP
{
    /// What the terrain of a worldspace reads (RenderingManager::getTerrainReach).
    struct TerrainReach
    {
        float mDistance = 0.f; // world units, as given to the terrain; 0: no distant terrain
        float mMinX = 0.f, mMaxX = 0.f, mMinY = 0.f, mMaxY = 0.f; // the land's bounds, in cells
        float mMinSize = 0.125f; // the quadtree's smallest node, in cells
        float mLodFactor = 1.f;
    };

    struct GridLoadCell
    {
        int mX;
        int mY;
        bool mRing; // past the grid: only its paged models are read
    };

    /// A bound for a hand-set viewing distance (?vd=); the high tier reads 84.
    constexpr std::size_t kGridLoadMaxCells = 256;

    namespace GridLoadDetail
    {
        inline unsigned int log2(unsigned int n)
        {
            unsigned int level = 0;
            while (n >>= 1)
                ++level;
            return level;
        }

        struct Traversal
        {
            float mX, mY; // the viewpoint, in cells
            float mDistance; // in cells
            int mGrid[4]; // min x, min y, max x, max y (exclusive), in cells
            const TerrainReach& mReach;
            std::set<std::pair<int, int>>& mOut;

            void takeNodes(float x0, float y0, float size) const
            {
                if (x0 > mReach.mMaxX || x0 + size < mReach.mMinX || y0 > mReach.mMaxY || y0 + size < mReach.mMinY)
                    return;
                const float ex = std::max({ x0 - mX, 0.f, mX - (x0 + size) });
                const float ey = std::max({ y0 - mY, 0.f, mY - (y0 + size) });
                const float dist = std::sqrt(ex * ex + ey * ey);
                if (dist > mDistance)
                    return; // the grid itself is always read; its caller names it
                const bool crossesGrid = size > 1.f && std::max(x0, static_cast<float>(mGrid[0]))
                        < std::min(x0 + size, static_cast<float>(mGrid[2]))
                    && std::max(y0, static_cast<float>(mGrid[1])) < std::min(y0 + size, static_cast<float>(mGrid[3]));
                const bool enough = !crossesGrid
                    && log2(static_cast<unsigned int>(size / mReach.mMinSize))
                        <= log2(static_cast<unsigned int>(dist / (mReach.mMinSize * mReach.mLodFactor)));
                // One cell or less: which part of it is read does not matter here.
                if (enough || size <= 1.f)
                {
                    for (int x = static_cast<int>(std::floor(x0)); static_cast<float>(x) < x0 + size; ++x)
                        for (int y = static_cast<int>(std::floor(y0)); static_cast<float>(y) < y0 + size; ++y)
                            mOut.emplace(x, y);
                    return;
                }
                const float half = size / 2.f;
                takeNodes(x0, y0, half);
                takeNodes(x0 + half, y0, half);
                takeNodes(x0, y0 + half, half);
                takeNodes(x0 + half, y0 + half, half);
            }
        };
    }

    /// The grid first, then the cells past it; nearest to (posX, posY) first in each.
    inline std::vector<GridLoadCell> cellsReadByGridLoad(
        float posX, float posY, int centreX, int centreY, int halfGrid, int cellSize, const TerrainReach& reach)
    {
        const float unit = static_cast<float>(cellSize);
        std::set<std::pair<int, int>> cells;
        const int width = static_cast<int>(reach.mMaxX - reach.mMinX);
        const int height = static_cast<int>(reach.mMaxY - reach.mMinY);
        if (reach.mDistance > 0.f && reach.mMinSize > 0.f && reach.mLodFactor > 0.f && width > 0 && height > 0)
        {
            // The tree's root (QuadTreeWorld::ensureQuadTreeBuilt): the bounds, rounded up to a power of two.
            int size = 1;
            while (size < std::max(width, height))
                size *= 2;
            const float rootX = (reach.mMinX + reach.mMaxX) / 2.f + static_cast<float>(size - width) / 2.f
                - static_cast<float>(size) / 2.f;
            const float rootY = (reach.mMinY + reach.mMaxY) / 2.f + static_cast<float>(size - height) / 2.f
                - static_cast<float>(size) / 2.f;
            const GridLoadDetail::Traversal traversal{ posX / unit, posY / unit, reach.mDistance / unit,
                { centreX - halfGrid, centreY - halfGrid, centreX + halfGrid + 1, centreY + halfGrid + 1 }, reach,
                cells };
            traversal.takeNodes(rootX, rootY, static_cast<float>(size));
        }
        for (int x = centreX - halfGrid; x <= centreX + halfGrid; ++x)
            for (int y = centreY - halfGrid; y <= centreY + halfGrid; ++y)
                cells.emplace(x, y);

        std::vector<std::pair<float, GridLoadCell>> sorted;
        sorted.reserve(cells.size());
        for (const auto& [x, y] : cells)
        {
            const bool ring = std::abs(x - centreX) > halfGrid || std::abs(y - centreY) > halfGrid;
            const float x0 = static_cast<float>(x) * unit;
            const float y0 = static_cast<float>(y) * unit;
            const float ex = std::max({ x0 - posX, 0.f, posX - (x0 + unit) });
            const float ey = std::max({ y0 - posY, 0.f, posY - (y0 + unit) });
            sorted.emplace_back(std::sqrt(ex * ex + ey * ey), GridLoadCell{ x, y, ring });
        }
        std::stable_sort(sorted.begin(), sorted.end(), [](const auto& a, const auto& b) {
            return a.second.mRing != b.second.mRing ? b.second.mRing : a.first < b.first;
        });
        if (sorted.size() > kGridLoadMaxCells)
            sorted.resize(kGridLoadMaxCells);
        std::vector<GridLoadCell> out;
        out.reserve(sorted.size());
        for (const auto& [distance, cell] : sorted)
            out.push_back(cell);
        return out;
    }
}

#endif
