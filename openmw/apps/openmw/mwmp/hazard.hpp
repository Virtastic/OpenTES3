// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_MWMP_HAZARD_H
#define GAME_MWMP_HAZARD_H

namespace MWMP
{
    // OT3-1063 finding 701: WHO JUDGES A HAZARD (HurtStandingActor: lava, the Dome of Udok's hot oil;
    // HurtCollidingActor: the Clockwork City's dicers, tenderizer and spikes).
    //
    // The sim peer judged it for everybody, by its own copy of the room. Two things in that copy are not
    // what the player sees. The crushers swing on each engine's own clock (their NIF controllers run on
    // the frame time since the engine started, a 4 s cycle), so the peer's swing and the player's are out
    // of step and a crusher that was up on the screen killed. And a bridge a lever lowers is the puller's
    // own (finding 178's rule: the lever runs on their client), so on the peer there is none: a player
    // standing still on it had their placed body drop into the oil and burn.
    //
    // So a hazard is judged like a fall: each player's own engine hurts its own player, by what it shows,
    // and claims the loss (recordFall -> hp.fall, taken only while the peer places the avatars); the peer
    // hurts everybody else in the room and never a placed avatar. The scripts run on both (the class
    // table's `hazard` reason, tools/scan-quests.mjs); one that only the peer runs still hurts all.
    enum class HazardPays
    {
        Here, // take it off this body, as single player does
        Claim, // our own player while the peer rules the body: hand it to Lua to claim
        No, // somebody else's engine judges this body
    };

    /// `placedAvatar`: on the peer, a player's body the owner's poses place (avatarsPlaced && isAvatar),
    /// in a script their own engine runs too.
    /// `client`: a multiplayer client. `self`: this engine's own player. `peerRules`: a holder simulates
    /// the world (peerRulesBody). `puppet`: a body another engine simulates.
    constexpr HazardPays hazardPays(bool placedAvatar, bool client, bool self, bool peerRules, bool puppet)
    {
        if (!client)
            return placedAvatar ? HazardPays::No : HazardPays::Here;
        if (self)
            return peerRules ? HazardPays::Claim : HazardPays::Here;
        return peerRules || puppet ? HazardPays::No : HazardPays::Here;
    }
}

#endif
