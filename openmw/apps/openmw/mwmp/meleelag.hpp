// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_MELEELAG_H
#define OPENMW_MWMP_MELEELAG_H

// OT3-1081: A PLAYER'S SWING IS JUDGED WITH THE LAG IT WAS AIMED THROUGH, within a bound.
//
// The sim peer resolves every player melee swing: the player's avatar swings there, and
// getHitContact (combat.cpp) looks for a body inside the weapon's reach and the vanilla arc
// (fCombatAngleXY) from the avatar's position and facing. But the player aimed at the puppets on
// their own screen. Each puppet shows its actor where the peer had it a stream delay ago: half a
// round trip, plus the interpolation buffer. The avatar itself stands where the owner's last pose
// put it, half a round trip ago. So a target that moves is off by its speed times that delay,
// and a target at arm's length is off by a large angle. Live 2026-12-01 had swings rejected as
// "reach" and "behind"/"angleXY" at 20-26 u from a guard.
//
// The slack is how far the target may be from where the peer has it and still be the body the
// player swung at:
//   slack = kBase + targetSpeed x kLagS, capped at kMax.
// kBase covers the avatar's own position delay and the stream's position quantisation. kLagS is
// the view delay of a target that moves: about 80 ms p95 round trip (live net.rtt) plus the
// interpolation buffer. kMax bounds what an honest swing can gain, so a swing never reaches more
// than 64 u (half a fCombatDistance) past vanilla. The reach check adds the slack to the weapon's
// reach. The arc check accepts the target when some point within `slack` of its centre lies
// inside the vanilla wedge, so a target that is close in front stays hittable while its observed
// centre jitters across the edge.
//
// Avatars only. An NPC's swing is resolved where its AI aims it, on the peer, with no lag, and
// stays vanilla. Pure: compiled with the host c++ by server/test/meleelag.test.ts.

#include <algorithm>
#include <cmath>

namespace MWMP
{
    namespace MeleeLag
    {
        constexpr float kBase = 24.f; // u: the avatar's own pose delay and the stream's quantisation
        constexpr float kLagS = 0.25f; // s of the target's own motion forgiven
        constexpr float kMax = 64.f; // u: the most a swing can gain over vanilla's reach or arc
    }

    /** How far (units) the target may be from where the peer has it for an avatar's swing.
     *  `targetSpeed`: the target's current movement speed (units/s). */
    inline float meleeLagSlack(float targetSpeed)
    {
        const float speed = std::isfinite(targetSpeed) ? std::max(0.f, targetSpeed) : 0.f;
        return std::min(MeleeLag::kMax, MeleeLag::kBase + speed * MeleeLag::kLagS);
    }

    /** Is a target whose centre lies at (dx, dy) from the attacker inside the vanilla arc, or within
     *  `slack` units of it? (fx, fy): the attacker's facing, a unit vector. `sinHalf`: the sine of the
     *  arc's half angle (fCombatAngleXY / 90). With slack 0 this is vanilla's test exactly: in front
     *  (dot > 0) and |sin(angle)| <= sinHalf. */
    inline bool inMeleeArc(float dx, float dy, float fx, float fy, float sinHalf, float slack)
    {
        const float len = std::sqrt(dx * dx + dy * dy);
        if (len <= 0.f)
            return slack > 0.f; // on top of the attacker: only lag can have put it there
        const float fwd = dx * fx + dy * fy; // along the facing
        const float side = std::abs(dx * fy - dy * fx); // off the facing ray
        if (fwd > 0.f && side / len <= sinHalf)
            return true; // vanilla's own test
        if (slack <= 0.f)
            return false;
        // Distance from the centre to the wedge: to its nearer edge ray when the centre projects onto
        // it, else to the apex.
        const float s = std::clamp(sinHalf, 0.f, 1.f);
        const float c = std::sqrt(1.f - s * s);
        // The nearer edge, in the (forward, side) frame: (c, s).
        const float along = fwd * c + side * s;
        const float dist = along > 0.f ? std::abs(side * c - fwd * s) : len;
        return dist <= slack;
    }

    /** OT3-1416: does a candidate body beat the best one so far for a swing's contact? A body inside
     *  vanilla's reach and arc (`inVanilla`) always beats one that only the lag slack let in; between
     *  two of the same kind the nearer wins (vanilla's rule). Without this the slack's widened arc let
     *  a party member's avatar standing beside or a step behind the swinger (overlapping, at -50 u)
     *  outrank the creature both were hitting at 60 u in plain sight: every blow went to the friend,
     *  the pvp veto dropped it, and the creature never took one (gate 169dd1e1: s109, s118). */
    inline bool meleeContactBetter(bool inVanilla, float dist, bool haveBest, bool bestInVanilla, float bestDist)
    {
        if (!haveBest)
            return true;
        if (inVanilla != bestInVanilla)
            return inVanilla;
        return dist < bestDist;
    }
}

#endif
