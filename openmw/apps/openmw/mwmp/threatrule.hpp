// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_THREATRULE_H
#define OPENMW_MWMP_THREATRULE_H

// OT3-478 / OT3-843: THE SIM PEER'S THREAT-LITE TARGET RANK, pure (no engine headers), so the host
// compiler tests it (server/test/threatrule.test.ts). AiSequence::execute moves the combat package
// with the LOWEST rank to the front; between players' bodies the avatar that hit the actor in the
// last kThreatMemorySec counts kThreatAttackerBonus units closer, and the body it already fights
// kThreatStickyBonus closer.
//
// The rank is a SIGNED square of the adjusted distance. OT3-478 clamped it at 0, so a tank 400 u
// off (400 - 768 < 0) and the healer the creature was biting (150 - 256 < 0) both ranked 0, and
// the tie kept the current target: the rule never fired while the healer stood in melee reach,
// which is exactly the case it exists for (s651 on 75690b46, every run). Below zero the order
// still follows the adjusted distance, so the lower one wins. Non-avatar targets keep vanilla's
// unsigned squared distance, which a negative rank always beats.
namespace MWMP
{
    constexpr float kThreatMemorySec = 6.f;
    constexpr float kThreatAttackerBonus = 768.f;
    constexpr float kThreatStickyBonus = 256.f;

    inline float threatRank(float distance, bool currentTarget, bool lastAttacker)
    {
        float d = distance;
        if (currentTarget)
            d -= kThreatStickyBonus;
        if (lastAttacker)
            d -= kThreatAttackerBonus;
        return d >= 0.f ? d * d : -(d * d);
    }
}

#endif
