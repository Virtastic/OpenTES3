// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWMP_DEATHCREDIT_HPP
#define OPENMW_MWMP_DEATHCREDIT_HPP

namespace MWMP
{
    // OT3-1063 finding 2599. HOW LONG A SCRIPT MAY TAKE TO READ A DEATH. The server credits a death to a character, and the
    // dead one's script reads OnDeath with that credit (OT3-292). Sixty retail scripts do nothing while a menu is open. In
    // the original the world waits with them; here it goes on, and the credit's 60 seconds went by behind an open pack.
    constexpr float sDeathCreditSeconds = 60.f;
    constexpr float sDeathCreditFrame = 1.f; ///< the most one frame counts

    /// The age of a credit `elapsed` seconds later: it stands still while a menu is open. No script can read during a long
    /// frame (a place that loads, a hidden tab), and a credit that comes in it is not as old as the frame is long.
    constexpr float deathCreditAge(float age, float elapsed, bool menuOpen)
    {
        return menuOpen ? age : age + (elapsed < sDeathCreditFrame ? elapsed : sDeathCreditFrame);
    }

    constexpr bool deathCreditHolds(float age)
    {
        return age <= sDeathCreditSeconds;
    }
}

#endif
