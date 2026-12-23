// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_MWMP_OWNBAR_H
#define GAME_MWMP_OWNBAR_H

namespace MWMP
{
    // OT3-1063 findings 1786, 1787: WHO TAKES WHAT MAGIC DOES TO A PLAYER'S BARS. While a simulator rules the
    // body, the player's page runs the same effects beside it: what an enemy laid on the player comes over up to
    // a second later (for the icon, the flash and the end), and what the page itself met (a trap, a mine) goes to
    // the simulator. Its bars are written four times a second from the simulator's.
    //
    // 1786: the page took an enemy's harm off those bars once more. The bar showed too little; what was left of
    // the player's health could run out on the page alone (a corpse for seconds, and a mark on the account); and
    // an enemy's Absorb Magicka, which the page read as magicka the player had spent, was paid twice.
    // 1787: harm without a duration (a proximity mine) lives for one frame. The page looks at its effects twice a
    // second, so nearly none of it ever reached the simulator, and nobody paid.
    enum class OwnBar
    {
        Move, // as in single player
        Reported, // the simulator's bars have it already
        Claim, // over in a frame: hand it to Lua to claim, as a script's loss is
    };

    /// `ruled`: this engine's own player, on a page, while a simulator rules the body (peerRulesBody).
    /// `mirrored`: a script put the effect on (ActiveSpells::Flag_Lua): the simulator's, or one it runs as well.
    /// `duration`: the effect's, in seconds; 0 = all at once.
    constexpr OwnBar ownBar(bool ruled, bool mirrored, float duration)
    {
        if (!ruled)
            return OwnBar::Move;
        if (mirrored)
            return OwnBar::Reported;
        return duration == 0.f ? OwnBar::Claim : OwnBar::Move;
    }

    /// What magic leaves on such a bar (`index`: 0 health, 1 magicka, 2 fatigue). A death and a fall to the ground
    /// are the simulator's word: its bars say so within a quarter of a second. A Drain that begins or a Fortify that
    /// ends comes on top of a bar that has it already.
    constexpr float ownBarLeft(int index, float before, float after)
    {
        const float least = index == 0 ? 1.f : 0.f;
        return index != 1 && before >= least && after < least ? least : after;
    }

    /// What such a bar shows while a claimed loss (recordSelfScriptLoss) is on its way: health that lasts at once.
    /// A lethal loss waits for the simulator, and less than one point is dead (CreatureStats::setDynamic); so does
    /// fatigue.
    constexpr float ownLossShown(int index, float current, float after)
    {
        return index == 0 && after >= 1.f ? after : current;
    }
}

#endif
