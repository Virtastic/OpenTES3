// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_AVATARMAGICKA_H
#define OPENMW_MWMP_AVATARMAGICKA_H

// Finding 1122: THE MAGICKA MAXIMUM OF A PLAYER'S BODY, pure (no engine headers), so the host compiler
// tests it (server/test/avatarmagicka1122.test.ts).
//
// The game gives the player fPCbaseMagickaMult (1) magicka per point of Intelligence and an NPC
// fNPCbaseMagickaMult (2). On the sim peer a player's body is an NPC to the engine and got the 2, so
// every change of its Intelligence or Fortify Maximum Magicka rescaled the current to a maximum up to
// twice the player's. That current is what the peer reports and the player's own bar takes.

namespace MWMP
{
    inline float baseMagickaMult(bool playerBody, float pcMult, float npcMult)
    {
        return playerBody ? pcMult : npcMult;
    }

    struct MagickaPool
    {
        float mBase;
        float mCurrent;
    };

    /// The pool after Intelligence or Fortify Maximum Magicka moved: a new maximum, the same share of it.
    inline MagickaPool rescaledMagicka(MagickaPool have, float baseMult, float fortifyMaximum, float intelligence)
    {
        const float base = (baseMult + fortifyMaximum * 0.1f) * intelligence;
        const float ratio = have.mBase > 0 ? have.mCurrent / have.mBase : 0;
        return { base, base * ratio };
    }
}

#endif
