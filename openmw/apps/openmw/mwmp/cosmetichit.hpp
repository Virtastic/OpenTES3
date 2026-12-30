// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_COSMETICHIT_H
#define OPENMW_MWMP_COSMETICHIT_H

// OT3-1063 (finding 012): WHAT A FRIEND'S BOLT SHOWS WHERE IT LANDS, on a third player's screen.
//
// Another player's spell bolt flies on this screen as a cosmetic copy (OT3-517: never inflicted
// here; the sim peer applies the spell). Until now the copy simply vanished on contact: no hit
// burst on the creature it struck, no explosion orb, no hit or area sound -- while on the
// caster's own screen (and in single player) the same bolt shows all of them. This plan is the
// visual half of vanilla's CastSpell::inflict for one Target-range effect of the bolt
// (spellcasting.cpp explodeSpell, playEffects), and nothing else: no effect is applied, no
// damage, no OnPCHitMe.
//
//   hitOnTarget  the effect's hit static and hit sound on the actor it struck (playEffects)
//   spawnArea    the effect's area static at the contact point, at `areaScale`: area x 2 for a
//                bolt with an area, 1 for one with none that met no actor (a wall, the ground, the
//                water). One with none that struck an actor has no area static: explodeSpell skips
//                it there, so the caster sees only the hit static (OT3-3669)
//   areaSound    the area sound, only for a bolt with an area (vanilla plays none otherwise)
//
// Pure: compiled with the host c++ by server/test/cosmetichit.test.ts.

namespace MWMP
{
    struct CosmeticHitPlan
    {
        bool hitOnTarget = false;
        bool spawnArea = false;
        float areaScale = 0.f;
        bool areaSound = false;
    };

    /** `range`: ESM::RangeType (0 self, 1 touch, 2 target); `area` in feet; `targetIsActor`: the bolt
     *  touched an actor (else a wall, the ground, water or nothing). */
    inline CosmeticHitPlan cosmeticHitPlan(int range, int area, bool targetIsActor)
    {
        CosmeticHitPlan plan;
        constexpr int kRangeTarget = 2; // ESM::RT_Target
        if (range != kRangeTarget)
            return plan; // a bolt carries only its Target effects; anything else shows nothing here
        plan.hitOnTarget = targetIsActor;
        if (area > 0)
        {
            plan.spawnArea = true;
            plan.areaScale = static_cast<float>(area * 2);
            plan.areaSound = true;
        }
        else if (!targetIsActor)
        {
            plan.spawnArea = true;
            plan.areaScale = 1.f;
        }
        return plan;
    }
}

#endif
