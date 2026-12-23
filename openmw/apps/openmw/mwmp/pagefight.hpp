// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_PAGEFIGHT_H
#define OPENMW_MWMP_PAGEFIGHT_H

// Finding 1433: WHO DECIDES THAT AN ACTOR FIGHTS THE PLAYER. The simulator does, and says it
// (scripts/mp/actors.lua MP_ActorAI), also when it is over. A page's copy of its actor runs no AI: a
// fight the page's own aggression check put on it was never executed, so never ended, and the
// simulator, which had none, had none to end. Npc::activate answered "in combat" for the whole visit.
//
// Pure: compiled with the host c++ by server/test/pagefight1433.test.ts.

#include <functional>
#include <unordered_set>

namespace MWMP
{
    /** Does this engine's aggression check speak for the actor? Not for a page's copy. */
    inline bool judgesOwnFights(bool client, bool puppet)
    {
        return !(client && puppet);
    }

    /** The actors for which this page itself began a fight while they were not copies yet (the first
     *  moments in a cell, the simulator away). Dropped when they become copies. */
    template <class Ref, class Hash = std::hash<Ref>, class Eq = std::equal_to<Ref>>
    class OwnFights
    {
        std::unordered_set<Ref, Hash, Eq> mRefs;

    public:
        void note(const Ref& ref) { mRefs.insert(ref); }
        /** The simulator said the actor fights: whatever was here, the fight is real now. */
        void forget(const Ref& ref) { mRefs.erase(ref); }
        bool take(const Ref& ref) { return mRefs.erase(ref) != 0; }
        void clear() { mRefs.clear(); }
    };
}

#endif
