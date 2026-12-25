// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_COPYAIM_H
#define OPENMW_MWMP_COPYAIM_H

// OT3-2705: HOW FAR AN ARCHER'S COPY LEANS INTO ITS AIM. The engine tilts the upper body by the pitch times a
// factor it keeps in its attack states (CharacterController::updateWeaponState). A copy's shot is played from Lua
// (scripts/mp/puppet.lua showSwing) and enters none of them, so friends and enemies aimed level whatever they shot at.
// Here the factor comes from the time in the group, as those states have it. Pure: the host test compiles it.

#include <algorithm>

namespace MWMP
{
    // The times of `shoot start`, `min attack`, `follow start` and `follow stop`; a key the group lacks is -1.
    inline float copyAimFactor(
        float now, float start, float minAttack, float followStart, float followStop, bool crossbow)
    {
        if (start < 0.f || now < start || (followStop >= 0.f && now > followStop))
            return 0.f; // drawing the weapon or putting it away
        if (now < minAttack)
            return (now - start) / (minAttack - start);
        if (followStart < 0.f || now <= followStart || followStop <= followStart)
            return 1.f;
        const float complete = (now - followStart) / (followStop - followStart);
        return std::max(0.f, 1.f - complete * (crossbow ? 10.f : 1.f)); // a crossbow is lowered to be loaded
    }
}

#endif
