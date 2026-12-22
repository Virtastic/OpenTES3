// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_AREAPREFETCH_H
#define OPENMW_MWMP_AREAPREFETCH_H

// THE CELLS WHOSE FILES ARE YET TO BE NAMED to the page in the background (Scene::prefetchQueuedCells, a few a
// tick), pure (no engine headers), so the host compiler tests it (server/test/areaprefetch.test.ts).
//
// Two kinds: the area behind a door within reach (OT3-762), and a trip (OT3-1697): a row of the Travel window, the
// Recall mark, the place a party leader went to. A trip is named once a session: the page keeps what it fetched.
// The cells a load reads in full go before those of which it reads only the distant statics, whoever asked: the
// Travel window has up to eight rows, and the one that is clicked may be the last.
#include <algorithm>
#include <deque>
#include <optional>
#include <set>
#include <utility>

namespace MWMP
{
    template <class Cell, class Trip>
    class AreaPrefetch
    {
    public:
        struct Entry
        {
            Cell mCell;
            bool mRing; // past the grid: only its paged models are read
            std::optional<Trip> mTrip; // empty: behind a door
        };

        void add(const Cell& cell, bool ring, const std::optional<Trip>& trip = {})
        {
            const auto rings = std::find_if(mQueue.begin(), mQueue.end(), [](const Entry& e) { return e.mRing; });
            mQueue.insert(ring ? mQueue.end() : rings, Entry{ cell, ring, trip });
        }

        /// True the first time; the caller then adds its cells.
        bool startTrip(const Trip& trip) { return mTrips.insert(trip).second; }

        bool empty() const { return mQueue.empty(); }

        /// Is the next cell a trip's? The page can drop those alone (?pftravel=0).
        bool nextIsTrip() const { return !mQueue.empty() && mQueue.front().mTrip.has_value(); }

        Entry take()
        {
            Entry entry = std::move(mQueue.front());
            mQueue.pop_front();
            return entry;
        }

        /// The player went somewhere. A trip that was not named to its end may be asked for again.
        void clear()
        {
            for (const Entry& entry : mQueue)
                if (entry.mTrip)
                    mTrips.erase(*entry.mTrip);
            mQueue.clear();
        }

    private:
        std::deque<Entry> mQueue;
        std::set<Trip> mTrips;
    };
}

#endif
