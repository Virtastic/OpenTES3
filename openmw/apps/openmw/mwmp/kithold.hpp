// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_KITHOLD_H
#define OPENMW_MWMP_KITHOLD_H

// Finding 928 (OT3-2369): THE PLAYER'S OWN GEAR IS PUT ON WHEN ITS FILES ARE HERE. No cell's list names it, so the frame
// that drew a new cuirass read it, the game stopped meanwhile. The body and the inventory's doll keep what they
// show until the new files are here, kWaitS at most: on a line too slow for that they change as before.
// What was here once never waits again. The rule only (Scene::playerKitHere asks the page), pure, so the host
// compiler tests it (server/test/idleaheadrules.test.ts).
#include <algorithm>
#include <set>
#include <vector>

namespace MWMP
{
    template <class Id>
    class KitHold
    {
    public:
        static constexpr double kWaitS = 6;

        /// What is worn now. Returns what to fetch, each thing once; here() answers for it.
        std::vector<Id> ask(const std::vector<Id>& worn, double now)
        {
            std::set<Id> missing;
            for (const Id& id : worn)
                if (!mHere.count(id))
                    missing.insert(id);
            if (missing == mAsked)
                return {};
            if (mAsked.empty())
                mSince = now; // a change of mind during a wait does not start the clock again
            mAsked = std::move(missing);
            return { mAsked.begin(), mAsked.end() };
        }

        /// May it be shown? `pageHasIt`: everything last asked for has come.
        bool here(bool pageHasIt, double now)
        {
            if (mAsked.empty())
                return true;
            if (!pageHasIt && now - mSince < kWaitS)
                return false;
            mHere.insert(mAsked.begin(), mAsked.end());
            mAsked.clear();
            return true;
        }

    private:
        std::set<Id> mHere, mAsked;
        double mSince = 0;
    };
}

#endif
