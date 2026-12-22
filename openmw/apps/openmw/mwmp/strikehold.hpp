// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_STRIKEHOLD_H
#define OPENMW_MWMP_STRIKEHOLD_H

// OT3-1063 (finding 532): AN ENCHANTED WEAPON'S STRIKE WAITS FOR THE SAME VERDICT AS ITS BLOW.
//
// A player's blow on an actor that forks (scripts/mp/forkrule.lua: a placed actor, alive, not
// Respawn-flagged, peaceful by default) is withheld on the shared original by the actor's own Lua
// Hit handler (companion.lua). Vanilla applies the weapon's on-strike enchantment BEFORE that
// handler runs, so the enchantment landed on the shared original all the same: it was wounded, it
// was "attacked" (an assault, and a fight with the avatar) and the copy never felt it. For such an
// actor the sim peer records the strike instead (MWMP::recordHeldStrike) and combat.lua
// onHeldStrike applies it where the blow went: the copy, or the original when nothing forks.
//
// This is only the part of forkrule.decide the engine can read; the scripts have the last word. It
// must never say yes to an actor that is hostile by default: those take the strike natively, in the
// blow's own frame (Soul Trap on a one-hit kill needs that). A story actor that is hostile by
// default is therefore not covered.
//
// Pure: compiled with the host c++ by server/test/strikehold.test.ts.

namespace MWMP
{
    /** forkrule.lua HOSTILE_FIGHT (pinned equal by the test). */
    constexpr int kHostileFight = 80;

    struct StrikeVictim
    {
        bool placed = false; // its RefNum names a content file (a variant or a spawn has none)
        bool dead = false;
        bool respawning = false;
        int fight = 0;
    };

    inline bool holdsStrike(bool simPeer, bool byAvatar, const StrikeVictim& v)
    {
        return simPeer && byAvatar && v.placed && !v.dead && !v.respawning && v.fight < kHostileFight;
    }
}

#endif
