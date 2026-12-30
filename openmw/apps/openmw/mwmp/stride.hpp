// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_STRIDE_HPP
#define OPENMW_MWMP_STRIDE_HPP

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string_view>

// OT3-3165 (finding 1974): A CREATURE'S COPY SETS ITS FEET DOWN WHEN THE CREATURE DOES.
//
// A creature goes on in surges, in step with its legs. Its copy goes where the stream says, surges and all, but its legs
// were at a moment of their own, so the foot on the ground slid to and fro under the body: a running guar's by 35 units
// within one stride. So the simulator says with each pose where in its stride the creature is, and the copy plays its
// own animation a little faster or slower until the two are at the same place, and goes along with the surge whole
// (sStrideMaxSpeed). Without a word about the stride a copy moves and plays as before.
//
// One number: the gait (0 to 7, strideKind) plus how much of one turn of its loop is over (0 to 1). -1: none.
namespace MWMP
{
    // The gaits that have a stride worth telling. The walk of a creature with a weapon in the hand (walkforward1h) is a
    // walk. Swimming and turning on the spot are left out: nothing is planted.
    inline int strideKind(std::string_view group)
    {
        constexpr std::string_view groups[]
            = { "walkforward", "walkback", "walkleft", "walkright", "runforward", "runback", "runleft", "runright" };
        for (int i = 0; i < 8; ++i)
            if (group.substr(0, groups[i].size()) == groups[i])
                return i;
        return -1;
    }

    // How far over the average of its gait a copy that keeps step may go (puppet.lua friend.STRIDE_MAX has the same).
    constexpr float sStrideMaxSpeed = 3.f;

    // In the pose (PROTOCOL.md): a stamped pose has the gait in its counter byte and the moment where the speed is
    // otherwise, which no page reads for an actor.
    constexpr std::uint8_t sPoseStride = 0x02;
    inline std::uint8_t strideCounter(float stride)
    {
        return static_cast<std::uint8_t>(sPoseStride | ((static_cast<int>(stride) & 7) << 2));
    }
    inline std::uint8_t strideByte(float stride)
    {
        return static_cast<std::uint8_t>(static_cast<int>((stride - std::floor(stride)) * 256.f) & 255);
    }
    inline float strideOf(std::uint8_t counter, std::uint8_t byte)
    {
        if ((counter & sPoseStride) == 0)
            return -1.f;
        return static_cast<float>((counter >> 2) & 7) + (static_cast<float>(byte) + 0.5f) / 256.f;
    }

    // How fast the copy's animation is to play this frame: `phase` is where it is in its loop, `want` where the creature
    // was at that same moment, `rate` how many turns a second the creature makes, `length` how long a turn takes at
    // speed 1. The way round is the shorter one, and the legs go at half to twice the creature's pace: they neither stop
    // nor race. -1: nothing to go by.
    inline float strideSpeed(float phase, float want, float rate, float length, float duration)
    {
        if (!(rate > 0.f) || !(length > 0.f) || !(duration > 0.f))
            return -1.f;
        float off = want - phase;
        off -= std::floor(off + 0.5f);
        const float turn = rate * duration;
        return std::clamp(turn + off, 0.5f * turn, 2.f * turn) * length / duration;
    }
}

#endif
