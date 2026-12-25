// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_CLANLAIR_H
#define OPENMW_MWMP_CLANLAIR_H

// OT3-1454: A CLAN'S VAMPIRES SPARE THEIR OWN CLAN, judged per avatar.
//
// Vanilla's Vampire_Aundae / Vampire_Berne / Vampire_Quarra (on every lair vampire) set Fight 30
// when `player->GetSpell "Vampire <Clan> Specials"` is 1, else Fight 90 and Disposition 20. On the
// sim peer `player` is the peer's own player, which never has the Specials, so every lair vampire
// was Fight 90 against every avatar, and a vampire player was attacked in their own clan's lair
// (s728). combat.cpp isAggressive now asks this for an avatar target: an actor that runs a clan's
// script is not aggressive toward an avatar whose body carries that clan's Specials (the avatar's
// spellbook is its owner's, avatars.lua). Other players keep the shared Fight 90; a fight the
// vampire is already in (the clan player struck first) stands. DECISIONS-V2 OT3-1454.
//
// Finding 980: MARARA SPARES EVERY VAMPIRE (vampireSpares). mararaScript sets Fight 30 when PCVampire
// is 1, a global the peer's own player never has, so the vampire who comes to talk about her unlife
// was attacked at the door. A body with any clan's Specials is one: Vampire_<Clan>_PC gives them and
// sets PCVampire in the same run, and the cure takes both. mertaScript and irarakScript look the
// same and are not: a frame later both read "Vampire Aundae Specials" and set Fight 90 again.
//
// Pure: compiled with the host c++ by server/test/clanlair.test.ts.

#include <cctype>
#include <string_view>

namespace MWMP
{
    /** `a` is `lower` (already lower case), whatever its case. */
    inline bool sameScript(std::string_view a, std::string_view lower)
    {
        if (a.size() != lower.size())
            return false;
        for (std::size_t i = 0; i < a.size(); ++i)
            if (std::tolower(static_cast<unsigned char>(a[i])) != lower[i])
                return false;
        return true;
    }

    /** The clan Specials spell id (lower case) that makes an actor running `script` passive, or
     *  empty when `script` is not one of the three clan scripts. Case-insensitive. */
    inline std::string_view clanSpecialsFor(std::string_view script)
    {
        if (sameScript(script, "vampire_aundae"))
            return "vampire aundae specials";
        if (sameScript(script, "vampire_berne"))
            return "vampire berne specials";
        if (sameScript(script, "vampire_quarra"))
            return "vampire quarra specials";
        return {};
    }

    /** Whether an actor running `script` leaves a body alone for being a vampire: `has(spell id)`
     *  tells whether that body carries the spell. */
    template <class Has>
    bool vampireSpares(std::string_view script, Has&& has)
    {
        if (const std::string_view specials = clanSpecialsFor(script); !specials.empty())
            return has(specials);
        if (!sameScript(script, "mararascript"))
            return false;
        return has("vampire aundae specials") || has("vampire berne specials") || has("vampire quarra specials");
    }
}

#endif
