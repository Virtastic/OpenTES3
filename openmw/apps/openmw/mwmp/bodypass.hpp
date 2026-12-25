// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_BODYPASS_H
#define OPENMW_MWMP_BODYPASS_H

// WHOSE BODY STOPS WHOM (movement only: blows, arrows and spells land as before; walls stop everybody).
//
// Morrowind has one player, and who stands in their way is their own doing. A doorway is one body wide, so here a
// player who reads, trades or has gone for a coffee in it shut the room for everybody:
//   * OT3-505, finding 688: players do not stop players.
//   * Finding 1233: nor does whoever walks with a player (a companion, an escort). It stands where its leader left
//     it, and nobody else can send it away.
//   * Finding 1232: an NPC goes round people as long as there is room. One that has tried and got nowhere
//     (held up, ObstacleCheck::isHeldUp) walks past them: an escort that never arrives ends a quest.
//     Finding 1755: so does a guard on the way to an arrest, whom the friends of the wanted player kept off for good.
//   * Finding 1146: a player and whoever serves ANOTHER player (a summon, a pack animal, a hireling in the middle of
//     a fight) walk past each other. It keeps behind its master, so in a tunnel it stood between the master and
//     everybody after them. A creature of your own stands in your way, as in the original.
//
// Engine free, so server/test/doorway1232.test.ts and tunnelpets1146.test.ts compile and run it.
namespace MWMP
{
    constexpr int kOwnMaster = -1; // the player at this screen

    struct BodySide
    {
        bool mPlayer = false; // a player's body: an avatar on the peer, ours or a friend's copy on a client
        bool mCompanion = false; // an NPC that follows or escorts a player
        bool mHeldUp = false; // an NPC on its way that people keep from it
        int mMaster = 0; // the player it is or serves (MWMechanics::bodyMaster): an id, kOwnMaster, 0 = nobody
    };

    /** One is a player and the other serves another one. */
    constexpr bool servesAnother(const BodySide& a, const BodySide& b)
    {
        return a.mPlayer != b.mPlayer && a.mMaster != 0 && b.mMaster != 0 && a.mMaster != b.mMaster;
    }

    /** Does `me`, moving, walk past `other`? `playersCollide`: the server's rule (mp.setPlayerCollision). */
    constexpr bool walksPast(const BodySide& me, const BodySide& other, bool playersCollide)
    {
        if (!playersCollide && servesAnother(me, other))
            return true;
        if (me.mHeldUp && other.mMaster != 0) // finding 1146: a summon in the doorway is as much in the way
            return true;
        if (!other.mPlayer && !other.mCompanion)
            return false;
        return me.mHeldUp || (me.mPlayer && !playersCollide);
    }
}

#endif
