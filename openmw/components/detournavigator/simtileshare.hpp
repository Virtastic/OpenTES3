#ifndef OPENMW_COMPONENTS_DETOURNAVIGATOR_SIMTILESHARE_H
#define OPENMW_COMPONENTS_DETOURNAVIGATOR_SIMTILESHARE_H

// Finding 1750. Which navmesh tiles the sim peer keeps while players stand in many places. Standard library
// only, so the host can run it (server/test/simtileshare.test.ts).
//
// A navmesh has a fixed number of tiles (dtNavMesh's pool, `max tiles number`). A tile is 870 units wide (128 cells of
// 0.2 / 0.0294). In single player all of them lie round the one player: 1024 tiles, a circle of 18 tiles (15,700
// units). The peer used to cut the pool into as many equal parts as there are occupied cells, plus one for its own
// body, and drew each part round the MIDDLE of the cell: with 8 places 113 tiles each, 5200 units, so a player in the
// corner of a cell had none at their feet.
//
// Now: a circle round each PLAYER, as wide as in single player, and only when all of them together do not fit are
// all made smaller by the same amount. Tiles two circles share count once, so a crowd costs little more than one
// player. The peer's own body gets none: nobody plays there.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <utility>
#include <vector>

namespace DetourNavigator
{
    struct SimTile
    {
        int mX = 0;
        int mY = 0;
        friend bool operator==(const SimTile& l, const SimTile& r) { return l.mX == r.mX && l.mY == r.mY; }
        friend bool operator<(const SimTile& l, const SimTile& r)
        {
            return l.mX != r.mX ? l.mX < r.mX : l.mY < r.mY;
        }
    };

    class SimTileShare
    {
    public:
        // One player's circle in single player: `max tiles number` as the game ships it.
        static constexpr int sVanillaTiles = 1024;
        // A circle stays where it is until its player is this many tiles from its middle (2600 units), so that
        // walking about does not throw tiles away and fetch them again on every report.
        static constexpr int sKeepTiles = 3;

        SimTileShare() = default;

        SimTileShare(std::vector<SimTile> centres, int maxTiles)
            : mCentres(std::move(centres))
        {
            if (mCentres.empty())
                return;
            // The largest squared radius whose union fits: the count only grows with it.
            int low = 0;
            int high = static_cast<int>(static_cast<double>(std::min(maxTiles, sVanillaTiles)) / sPi);
            while (low < high)
            {
                const int middle = (low + high + 1) / 2;
                if (count(makeRows(middle)) <= maxTiles)
                    low = middle;
                else
                    high = middle - 1;
            }
            mRadiusSqr = low;
            mRows = makeRows(low);
        }

        // Off: no player anywhere (single player, a browser, an empty world). The caller's own rule holds.
        bool active() const { return !mCentres.empty(); }

        const std::vector<SimTile>& centres() const { return mCentres; }

        float radius() const { return std::sqrt(static_cast<float>(mRadiusSqr)); }

        // How many tiles ahead a walker near a player may plan (finding 1325): what is left of the circle when the
        // player is sKeepTiles from its middle, and one for the walker being ahead of the player.
        float reach() const
        {
            return std::max(1.f, std::floor(radius()) - 1 - static_cast<float>(sKeepTiles));
        }

        int tiles() const { return count(mRows); }

        bool contains(int x, int y) const
        {
            auto it = std::upper_bound(mRows.begin(), mRows.end(), Row{ y, x, x },
                [](const Row& l, const Row& r) { return l.mY != r.mY ? l.mY < r.mY : l.mBegin < r.mBegin; });
            if (it == mRows.begin())
                return false;
            --it;
            return it->mY == y && x <= it->mLast;
        }

        template <class Function>
        void forEach(Function&& function) const
        {
            for (const Row& row : mRows)
                for (int x = row.mBegin; x <= row.mLast; ++x)
                    function(x, row.mY);
        }

        // Where the circles go for players standing on `players`, given where they were. Sorted, so an unchanged
        // answer compares equal.
        static std::vector<SimTile> place(const std::vector<SimTile>& before, const std::vector<SimTile>& players)
        {
            const auto near = [](const std::vector<SimTile>& in, const SimTile& player) {
                return std::find_if(in.begin(), in.end(), [&](const SimTile& c) {
                    const double dx = static_cast<double>(c.mX) - player.mX;
                    const double dy = static_cast<double>(c.mY) - player.mY;
                    return dx * dx + dy * dy <= static_cast<double>(sKeepTiles * sKeepTiles);
                });
            };
            std::vector<SimTile> out;
            for (const SimTile& player : players)
            {
                if (near(out, player) != out.end())
                    continue;
                const auto old = near(before, player);
                out.push_back(old != before.end() ? *old : player);
            }
            std::sort(out.begin(), out.end());
            return out;
        }

    private:
        static constexpr double sPi = 3.14159265358979323846;

        struct Row
        {
            int mY;
            int mBegin;
            int mLast;
        };

        std::vector<SimTile> mCentres;
        std::vector<Row> mRows; // sorted, never touching or overlapping within a row
        int mRadiusSqr = 0;

        std::vector<Row> makeRows(int radiusSqr) const
        {
            const int radius = static_cast<int>(std::sqrt(static_cast<double>(radiusSqr)));
            std::vector<Row> all;
            all.reserve(mCentres.size() * static_cast<std::size_t>(2 * radius + 1));
            for (const SimTile& c : mCentres)
                for (int dy = -radius; dy <= radius; ++dy)
                {
                    const int w = static_cast<int>(std::sqrt(static_cast<double>(radiusSqr - dy * dy)));
                    all.push_back(Row{ c.mY + dy, c.mX - w, c.mX + w });
                }
            std::sort(all.begin(), all.end(),
                [](const Row& l, const Row& r) { return l.mY != r.mY ? l.mY < r.mY : l.mBegin < r.mBegin; });
            std::vector<Row> out;
            for (const Row& row : all)
            {
                if (!out.empty() && out.back().mY == row.mY && row.mBegin <= out.back().mLast + 1)
                    out.back().mLast = std::max(out.back().mLast, row.mLast);
                else
                    out.push_back(row);
            }
            return out;
        }

        static int count(const std::vector<Row>& rows)
        {
            int n = 0;
            for (const Row& row : rows)
                n += row.mLast - row.mBegin + 1;
            return n;
        }
    };
}

#endif
