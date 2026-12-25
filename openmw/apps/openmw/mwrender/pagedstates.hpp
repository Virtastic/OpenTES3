// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_PAGEDSTATES_H
#define OPENMW_MWRENDER_PAGEDSTATES_H

#include <map>
#include <utility>
#include <vector>

#include <components/esm/refid.hpp>

namespace MWRender
{
    /// OT3-2064: which scripted objects of the distant chunks are hidden. The rule, for a cell that is not loaded:
    /// what the object's own script says for this player (MWScript::judgeSelfState), unless the player has been in
    /// the cell since that answer last changed: then the state it was left in. A friend's Raven Rock seen from
    /// inside does not vanish on the way out, and a stage reached while away shows without a visit.
    class PagedStates
    {
    public:
        using Verdicts = std::map<ESM::RefId, bool>; ///< script, hidden; a script not in it says nothing

        /// @return the scripts whose answer changed
        std::vector<ESM::RefId> set(Verdicts verdicts)
        {
            std::vector<ESM::RefId> changed;
            for (const auto& [script, hidden] : verdicts)
            {
                const auto old = mVerdicts.find(script);
                if (old == mVerdicts.end() || old->second != hidden)
                    changed.push_back(script);
            }
            for (const auto& [script, hidden] : mVerdicts)
                if (!verdicts.contains(script))
                    changed.push_back(script);
            if (changed.empty())
                return changed;
            ++mNow;
            for (const ESM::RefId& script : changed)
                mChanged[script] = mNow;
            mVerdicts = std::move(verdicts);
            return changed;
        }

        void left(int cellX, int cellY) { mLeft[{ cellX, cellY }] = mNow; }

        /// Another game is loaded: the cells left were another's.
        /// @return true if there were any
        bool forgetCells() { return !std::exchange(mLeft, {}).empty(); }

        /// @param known the state the object itself has or had on this client (shown when never loaded)
        bool hidden(const ESM::RefId& script, int cellX, int cellY, bool known) const
        {
            const auto verdict = mVerdicts.find(script);
            if (verdict == mVerdicts.end())
                return known;
            const auto left = mLeft.find({ cellX, cellY });
            if (left != mLeft.end() && left->second >= mChanged.at(script))
                return known;
            return verdict->second;
        }

    private:
        unsigned mNow = 0;
        Verdicts mVerdicts;
        std::map<ESM::RefId, unsigned> mChanged;
        std::map<std::pair<int, int>, unsigned> mLeft;
    };
}

#endif
