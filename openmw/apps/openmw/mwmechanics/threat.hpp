// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MECHANICS_THREAT_H
#define OPENMW_MECHANICS_THREAT_H

// OT3-1077: THE ENGINE GLUE OF THE SIM PEER'S THREAT TABLE (the table itself, pure and host-tested,
// is mwmp/aggro.hpp). Sim peer only, and only when [aggro] enabled (OPENMW_MP_AGGRO): everywhere
// else on() is false and every call here returns at once, so clients and single player are
// vanilla.
//
// Fed by: Npc::onHit / Creature::onHit (a hit attempt pulls; health damage adds), spelleffects.cpp
// (a harmful effect's health loss per tick, damage over time included; a heal on an ally; a buff on
// an ally), and the fork's replayed first blow (luabindings forkFirstBlow).
// Obeyed by: AiSequence::execute, which fights the target chooseTarget names among its Combat
// packages. Guards, actors in pursuit and an NPC fighting a wanted player keep the vanilla rule.

#include <string>
#include <vector>

namespace MWWorld
{
    class Ptr;
}

namespace MWMechanics
{
    class AiSequence;

    namespace Threat
    {
        /** The sim peer with [aggro] enabled. Read once. */
        bool on();

        /** `attacker` attempted a blow (a miss too) or a harmful spell on `victim`. */
        void notePull(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker);
        /** `attacker` took `amount` health from `victim`; `magic` = a spell or effect over time. */
        void noteDamage(const MWWorld::Ptr& victim, const MWWorld::Ptr& attacker, float amount, bool magic);
        /** A magic effect of `caster` on `target` has just been applied for one tick. `healthDelta`
         *  = the target's health after minus before; `harmful` the effect's flag; `firstApply` =
         *  its first tick; `temporary` = a cast (not equipment or an ability). */
        void noteMagic(const MWWorld::Ptr& target, const MWWorld::Ptr& caster, float healthDelta, bool harmful,
            bool firstApply, bool temporary);

        struct Choice
        {
            int index = -1; // into `targets`; -1 = keep the vanilla choice
            bool changed = false; // the sequence was changed (combat stopped or started): re-read it
        };
        /** `actor`'s Combat package targets this frame, front to back, and the one the vanilla
         *  rule chose. Ticks the table (decay, drops, the reset when it empties) and names the
         *  target to fight. */
        Choice chooseTarget(const MWWorld::Ptr& actor, AiSequence& seq, const std::vector<MWWorld::Ptr>& targets,
            int vanillaPick, float duration);
        /** The actor's sequence has no Combat package in front: its table (if any) is forgotten,
         *  and an actor that still had players in it resets (forgives; heals with resetHeal). */
        void idle(const MWWorld::Ptr& actor, AiSequence& seq);

        /** Finding 2251: a friend of `actor` follows the other side now (a Command), and the engine ends `actor`'s fight with
         *  it (AiSequence::stack): its players have not left it, so it keeps its wounds. */
        void noteTruce(const MWWorld::Ptr& actor);

        /** One line: the actor's table, highest first ("pid=3:42.0* pid=4:12.5"; * = current). */
        std::string describe(const MWWorld::Ptr& actor);
    }
}

#endif
