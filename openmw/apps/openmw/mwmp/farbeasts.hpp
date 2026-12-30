// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_FARBEASTS_HPP
#define OPENMW_MWMP_FARBEASTS_HPP

#include <algorithm>

// OT3-3717: HOW FAR A CREATURE IS SHOWN AND MOVED ON THE LOW SETTING.
//
// Low asks for the smallest actors processing range (3,584 units, 51 m), because a person costs 20 to 25 draws. A
// creature costs a few, and outdoors on average 1.6 of them stand in view between there and 7,168 units, where medium
// ends (counted from the retail files; nearer 0.6). Only one the simulator moves: its copy here has no thoughts of its
// own to pay for, and it is moved out there on medium already. People, and everything offline, stay as they are.
namespace MWMP
{
    constexpr float sFarBeasts = 7168.f;

    /// @param range the actors processing range  @param puppet moved by the simulator, on a player's page  @param person an NPC or a player
    constexpr float processingRange(float range, bool on, bool puppet, bool person)
    {
        return on && puppet && !person ? std::max(range, sFarBeasts) : range;
    }
}

#endif
