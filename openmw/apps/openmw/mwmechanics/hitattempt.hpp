#ifndef OPENMW_MWMECHANICS_HITATTEMPT_H
#define OPENMW_MWMECHANICS_HITATTEMPT_H

namespace MWMechanics
{
    // OT3-914: HOW LONG A BODY REMEMBERS WHOM IT LAST SWUNG AT (CreatureStats hit-attempt actor).
    //
    // A follower joins its leader's fight through that memory: Actors::engageCombat starts combat
    // between a follower and actor2 when an ally's hit-attempt actor is actor2 (the leader struck
    // it, or it struck the leader). engageCombat runs on each actor's ~1 s engage timer.
    //
    // Vanilla clears the memory every frame for every actor that is not in combat, EXCEPT the
    // player, whose AI never holds a combat package: the player's memory is dropped only when the
    // remembered actor itself stops fighting, dies, leaves the processing range or leaves the cell.
    // On the sim peer a player's body is an AVATAR, an NPC with its AI off, so it never "is in
    // combat" either -- but it was not excepted. A's blow on the mudcrab stored the crab on A's
    // avatar and the very next frame wiped it, so the companion's 1 s engage check almost never
    // saw it, and the follower stood by its leader with its Follow package while the crab fought
    // (s622 at 871d1e5d: "holds no Combat package", the retry passed by luck of the timer).
    //
    // The rule is now the player's for every player body (the player and the avatars), applied in
    // Actors::update (actors.cpp); this is the pure part, unit-tested in
    // apps/openmw_tests/mwmechanics/testhitattempt.cpp.

    // Whether an actor drops its own memory this frame. A player body never does on its own.
    inline bool dropsOwnHitAttempt(bool playerBody, bool dead, bool inCombat, bool inProcessingRange)
    {
        if (playerBody)
            return false;
        return dead || !inCombat || !inProcessingRange;
    }

    // Whether a player body's memory of `foe` is stale: the foe is gone or not in a cell, or the
    // foe's own memory would drop this frame (dead, out of combat, out of range) -- the same
    // moment vanilla clears the player's (the foe-side clear in Actors::update).
    inline bool playerBodyHitAttemptStale(
        bool foeFound, bool foeInCell, bool foeDead, bool foeInCombat, bool foeInProcessingRange)
    {
        if (!foeFound || !foeInCell)
            return true;
        return dropsOwnHitAttempt(false, foeDead, foeInCombat, foeInProcessingRange);
    }
}

#endif
