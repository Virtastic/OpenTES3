#ifndef OPENMW_COMPONENTS_DETOURNAVIGATOR_TILELOOKUP_H
#define OPENMW_COMPONENTS_DETOURNAVIGATOR_TILELOOKUP_H

// Finding 1324. Standard library only, so the host can run it (server/test/navreview.test.ts).

#include <limits>
#include <tuple>

namespace DetourNavigator
{
    /// Whether `tiles`, a std::set of (agent, tile) sorted by agent, then x, then y, has a tile of `agent` from min to
    /// max, both included. Goes from hit to hit in the order of the set and never reads what lies between: while the
    /// tiles of a new place are queued the set has tens of thousands, and every walker without a plan asks again
    /// four times a second, holding the lock the builders need.
    template <class Tiles, class Agent, class Tile>
    bool hasTileInRange(const Tiles& tiles, const Agent& agent, const Tile& min, const Tile& max)
    {
        auto it = tiles.lower_bound(std::make_tuple(agent, min));
        while (it != tiles.end() && std::get<0>(*it) == agent)
        {
            const Tile& tile = std::get<1>(*it);
            if (tile.x() > max.x())
                return false;
            if (tile.y() < min.y())
                it = tiles.lower_bound(std::make_tuple(agent, Tile(tile.x(), min.y())));
            else if (tile.y() <= max.y())
                return true;
            else if (tile.x() == std::numeric_limits<int>::max())
                return false;
            else
                it = tiles.lower_bound(std::make_tuple(agent, Tile(tile.x() + 1, min.y())));
        }
        return false;
    }
}

#endif
