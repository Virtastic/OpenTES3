#ifndef GAME_MWWORLD_GRIDARRIVAL_H
#define GAME_MWWORLD_GRIDARRIVAL_H

#include <algorithm>
#include <cstdlib>
#include <optional>
#include <set>
#include <utility>
#include <vector>

namespace MWWorld
{
    // OT3-3253: A BORDER CROSSED ON FOOT, ONE NEW CELL A FRAME (Scene::arriveInParts).
    //
    // The three or five new cells of the next grid begin 7,168 units ahead of whoever crosses the border. They come in
    // while the old grid still stands, and the frame after the last one changes the grid. This holds which grid is on its
    // way, and what MWScript's CellChanged answers in a cell that came before the others.
    //
    // Pure (no engine types) so it is unit-tested on its own; Cell is CellStore in the game.
    template <class Cell>
    class GridArrival
    {
    public:
        using Index = std::pair<int, int>;

        /// Whoever walks changes to the grid beside the old one. Anything else is a jump and stays in one piece.
        static bool isBeside(Index from, Index to)
        {
            return from != to && std::abs(from.first - to.first) <= 1 && std::abs(from.second - to.second) <= 1;
        }

        /// The cell to load in this frame, the nearest to the player. Nothing: none is missing, or one is less than half a
        /// cell away (somebody very fast, or very slow frames), and then the rest must come at once.
        static std::optional<Index> next(const std::vector<Index>& missing, float x, float y, float cellSize)
        {
            std::optional<Index> best;
            float least = 0.f;
            for (const Index& cell : missing)
            {
                const auto away = [&](int index, float at) {
                    const float from = static_cast<float>(index) * cellSize;
                    return std::max({ from - at, at - (from + cellSize), 0.f });
                };
                const float distance = std::max(away(cell.first, x), away(cell.second, y));
                if (!best.has_value() || distance < least)
                {
                    best = cell;
                    least = distance;
                }
            }
            if (best.has_value() && least < cellSize / 2)
                return std::nullopt;
            return best;
        }

        /// True the first time this grid is asked for: its ground is to be made ready first.
        bool begin(Index grid)
        {
            if (mGrid == grid)
                return false;
            mGrid = grid;
            return true;
        }

        bool isReady(Index grid) const { return mGrid == grid; }

        /// The grid has changed (\a whole), or the player is somewhere else, which every cell is told of. True when one was
        /// on its way.
        bool end(bool whole)
        {
            const bool was = mGrid.has_value();
            mGrid.reset();
            if (!whole)
                mSeen.clear();
            return was;
        }

        // Scripts see CellChanged = 1 in one frame after a grid load. A cell that came early has had its frame when the
        // grid changes: not a second one.
        void loaded(const Cell* cell) { mNew.insert(cell); }

        void unloaded(const Cell* cell)
        {
            mNew.erase(cell);
            mSeen.erase(cell);
        }

        /// CellChanged for a cell that came early; nothing: as for every other cell.
        std::optional<bool> changed(const Cell* cell) const
        {
            if (mNew.contains(cell))
                return true;
            if (mSeen.contains(cell))
                return false;
            return std::nullopt;
        }

        /// The scripts have run for this frame.
        void scriptsRan()
        {
            if (mGrid.has_value())
                mSeen.insert(mNew.begin(), mNew.end());
            else
                mSeen.clear();
            mNew.clear();
        }

    private:
        std::optional<Index> mGrid;
        std::set<const Cell*> mNew;
        std::set<const Cell*> mSeen;
    };
}

#endif
