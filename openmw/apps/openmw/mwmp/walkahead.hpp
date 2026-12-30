// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_WALKAHEAD_H
#define OPENMW_MWMP_WALKAHEAD_H

// WHAT COMES INTO VIEW ON FOOT (finding 1662), pure (no engine headers), so the host compiler tests it
// (server/test/walkahead1662.test.ts). Scene::prefetchNearbyFiles asks it outdoors, every tick.
//
// A grid load names every cell the terrain reads from where the player stands at that moment
// (gridloadcells.hpp). The terrain follows the player, not the grid: on the way to the next border more cells
// come into its reach, and it reads their houses, rocks and trees in the frame that happens. Nobody had named
// those, so each file that was not on the device yet stopped the game. This names them while they are still
// some seconds away, by the terrain's own rule, taken from a point ahead of the player.
#include "gridloadcells.hpp"

#include <algorithm>
#include <cmath>
#include <set>
#include <utility>
#include <vector>

namespace MWMP
{
    class WalkAhead
    {
    public:
        static constexpr float sEvery = 512.f; // looked at again after this many units
        static constexpr float sSeconds = 6.f; // how far ahead, at the player's own pace,
        static constexpr float sLeast = 3000.f; // and at least and at most, in units
        static constexpr float sMost = 6000.f;
        static constexpr float sJump = 4096.f; // more than this between two looks is no walk

        /// OT3-1679: how far ahead of the player the cells of the next grid are looked for. They are named `reach` units
        /// before they are loaded and `usual` (a second of the way) sooner: seven seconds at a run, two with a strong
        /// spell of flying or jumping. From 600 units a second on it is sSeconds, as far as sMost.
        static float nextGrid(float speed, float usual, float reach)
        {
            return std::max(usual, std::min(speed * sSeconds - reach, sMost));
        }

        /// A grid load has begun and names all that is read from where the player stands.
        void reset() { mKnown = false; }

        /// Once a tick, `dt` seconds. The cells to be named now, nearest to the point ahead first; mostly none.
        /// `reach` is a function: it is asked only when there is something to look at.
        template <class Reach>
        std::vector<GridLoadCell> look(
            float x, float y, float dt, int centreX, int centreY, int halfGrid, int cellSize, const Reach& reach)
        {
            const float dx = x - mX, dy = y - mY, moved = std::sqrt(dx * dx + dy * dy);
            mTime += dt;
            if (!mKnown || !(moved <= sJump))
            {
                mNamed.clear();
                for (const GridLoadCell& c : cellsReadByGridLoad(x, y, centreX, centreY, halfGrid, cellSize, reach()))
                    mNamed.emplace(c.mX, c.mY);
                mKnown = true;
                start(x, y);
                return {};
            }
            if (moved < sEvery)
                return {};
            const float ahead = std::clamp(moved / std::max(mTime, 0.001f) * sSeconds, sLeast, sMost) / moved;
            std::vector<GridLoadCell> cells = cellsReadByGridLoad(
                x + dx * ahead, y + dy * ahead, centreX, centreY, halfGrid, cellSize, reach());
            std::erase_if(cells, [&](const GridLoadCell& c) { return !mNamed.emplace(c.mX, c.mY).second; });
            start(x, y);
            return cells;
        }

    private:
        void start(float x, float y)
        {
            mX = x;
            mY = y;
            mTime = 0.f;
        }

        bool mKnown = false;
        float mX = 0.f, mY = 0.f, mTime = 0.f;
        std::set<std::pair<int, int>> mNamed;
    };
}

#endif
