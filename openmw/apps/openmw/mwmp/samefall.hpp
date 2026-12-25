// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWMP_SAMEFALL_HPP
#define OPENMW_MWMP_SAMEFALL_HPP

namespace MWMP
{
    // OT3-1063 finding 1975. ONE DEATH, ONE FALL. The engine picks one of an actor's falls at random, and a fall carries the
    // body along: a person's 87 to 137 units, each another way. The simulator and every page picked their own, so a body lay
    // up to 245 units apart, and one further off than 128 was moved once it lay still (finding 448). The death says which.
    constexpr int sFalls = 10; // character.hpp: CharState_Death1 to CharState_DeathKnockOut

    /// The fall a body plays: the one it was told (`told`, -1: none), or -1, and the engine picks one as it always did.
    constexpr int fallToPlay(bool copy, int told, bool hasAnimation)
    {
        return copy && told >= 0 && told < sFalls && hasAnimation ? told : -1;
    }
}

#endif
