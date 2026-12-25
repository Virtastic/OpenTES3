// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWMP_PUPPETPACE_HPP
#define OPENMW_MWMP_PUPPETPACE_HPP

namespace MWMP
{
    // OT3-1063 finding 1971. A WEREWOLF WITH EMPTY HANDS RUNS fWereWolfRunMult TIMES FASTER (1.3), and the engine adds that
    // in getMaxSpeed alone. puppet.lua orders a copy a fraction of getRunSpeed, so a werewolf's copy went 1.3 times as fast
    // as it was told, ran past every stop and walked back. For a copy the factor is part of the run speed instead, once.
    /// What a copy's (`copy`) or any other body's run or top speed is multiplied by.
    inline float werewolfRun(bool copy, bool forRunSpeed, bool werewolf, bool emptyHands, float mult)
    {
        return werewolf && emptyHands && copy == forRunSpeed ? mult : 1.f;
    }

    // OT3-1063 finding 1972. A RUN IS TOLD FROM A WALK BY THE WALK OF THE PLACE. The stream calls somebody running when they go
    // faster than their walk, and in water everybody goes at about half their pace on land: whoever ran with Athletics
    // under 25 or so was sent as walking, could not keep up on the page, ran after, and changed stroke twice a second.
    /// The walk a body in the water would do: its top speed there, less what its run adds.
    inline float walkInWater(float topSpeed, float walkSpeed, float runSpeed, bool running)
    {
        return running && runSpeed > 0.f ? topSpeed * walkSpeed / runSpeed : topSpeed;
    }
}

#endif
