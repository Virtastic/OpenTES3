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

#include <cstddef>
#include <functional>
#include <unordered_set>
#include <vector>

namespace MWMP
{
    /** Finding 1467: WHO HURTS THIS BODY. A page's blow, arrow or spell does nothing to a body the simulator rules: it lands
     *  there. That a body is one, its mark (`puppet`) says, and the mark comes with the simulator's first word on the cell: a
     *  round trip after the door, up to a second for one that loads late. What landed before it killed on this screen alone.
     *  So the page does not wait for the mark: `simulated`, somebody simulates this world (peerRulesBody, known before
     *  the first cell loads), is enough for everybody but our own player (`self`). A page runs its actors itself while
     *  its character is made (`creating`) and in the two rooms of the opening, which nobody simulates (`openingRoom`). */
    inline bool hurtElsewhere(bool client, bool puppet, bool self, bool simulated, bool creating, bool openingRoom)
    {
        return puppet || (client && !self && simulated && !creating && !openingRoom);
    }

    /** Finding 1789: WHOSE BLOWS, SHOTS AND SPELLS ARE ONLY A PICTURE. A copy's (findings 1784, 1785), and with the simulator
     *  away everybody's but our own player's: the page moves the people itself then, and whoever fought went on hurting the
     *  player for real, while the player's own blows at them do nothing until it is back. Same exceptions as above. */
    inline bool onlyShown(bool client, bool puppet, bool self, bool creating, bool openingRoom)
    {
        return hurtElsewhere(client, puppet, self, true, creating, openingRoom);
    }

    /** Does this engine's aggression check speak for the actor? Not for a page's copy (finding 1433), and finding 1901: not
     *  before the mark either. The check runs in an actor's first frames, the mark comes a round trip to a second later: at
     *  every login, door and teleport whoever is hostile shouted and the battle music began, and it all stopped with the mark. */
    inline bool judgesOwnFights(
        bool client, bool puppet, bool simulated = false, bool creating = false, bool openingRoom = false)
    {
        return !client || !hurtElsewhere(client, puppet, false, simulated, creating, openingRoom);
    }

    /** Finding 1327: what our spells do to a body the simulator rules waits here for the body's puppet.lua, which since finding
     *  1467 may never come (the mark was not asked for). Such a hit stayed, and `most` of them shut out every later one, so
     *  that our magic hurt nobody until the next login. The oldest one goes: a hit that is taken is taken within a frame. */
    template <class Hit>
    void keepNewest(std::vector<Hit>& waiting, const Hit& hit, std::size_t most)
    {
        if (waiting.size() >= most)
            waiting.erase(waiting.begin(), waiting.begin() + static_cast<std::ptrdiff_t>(waiting.size() - most + 1));
        waiting.push_back(hit);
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
