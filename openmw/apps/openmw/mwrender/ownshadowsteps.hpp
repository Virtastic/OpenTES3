// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_RENDER_OWNSHADOWSTEPS_H
#define GAME_RENDER_OWNSHADOWSTEPS_H

// OT3-1211: which movement the body that casts the player's shadow in first person plays, and where in it it stands.
// The game's first-person skeleton has no movement for crouching still, for floating still and for swimming: there the
// arms play the standing or the walking one, and the whole body, which has them, plays its own. No dependencies, so a host
// g++ builds the test (wasm-build/ownshadow-hosttest/test.cpp).

#include <cmath>
#include <string>
#include <string_view>

namespace MWRender::OwnShadowSteps
{
    /// "idle" and "idle" with a weapon's short name ("idle1h", "idle2c", "idlehh"), but not a movement of its own
    /// ("idle2" to "idle9", "idlestorm", "idlesneak", "idleswim").
    inline bool isStanding(std::string_view group)
    {
        if (!group.starts_with("idle"))
            return false;
        const std::string_view rest = group.substr(4);
        if (rest.size() == 1 && rest[0] >= '2' && rest[0] <= '9')
            return false;
        return rest != "storm" && rest != "sneak" && rest != "swim";
    }

    /// "walkforward1h" is "swimwalkforward": who swims has no movement of their own for each weapon. Empty: not a step.
    inline std::string swimming(std::string_view group)
    {
        for (const std::string_view pace : { "walk", "run", "turn" })
            if (group.starts_with(pace))
                for (const std::string_view way : { "forward", "back", "left", "right" })
                    if (group.substr(pace.size()).starts_with(way))
                        return "swim" + std::string(pace) + std::string(way);
        return {};
    }

    /// What the body plays while the arms play `group`. armsHave, bodyHas: does that skeleton have a movement?
    template <class ArmsHave, class BodyHas>
    std::string bodyGroup(
        std::string_view group, bool sneaks, bool swims, const ArmsHave& armsHave, const BodyHas& bodyHas)
    {
        std::string own;
        if (isStanding(group))
            own = swims ? "idleswim" : sneaks ? "idlesneak" : "";
        else if (swims)
            own = swimming(group);
        // The arms that have it (a werewolf's) play it themselves, and mean what they play.
        if (!own.empty() && !armsHave(own) && bodyHas(own))
            return own;
        return std::string(group);
    }

    /// The same movement in both skeletons is equally long but for "idle1h", "idle2c" and "swimknockdown".
    inline bool sameLength(float arms, float body)
    {
        return std::abs(arms - body) < 0.05f;
    }

    /// How far into the body's movement: as far as the arms are in theirs, in seconds or, where the lengths differ, in share.
    inline float into(float arms, float armsLength, float bodyLength)
    {
        if (sameLength(armsLength, bodyLength) || armsLength <= 0.f)
            return arms;
        return arms * bodyLength / armsLength;
    }

    /// The engine paces first-person steps by these fixed speeds (CharacterController::refreshMovementAnims), since the arms'
    /// movements cover no ground. The body's own swimming does: what the pace is multiplied by. bodySpeed 0: unknown.
    inline float pace(std::string_view armsGroup, float bodySpeed)
    {
        if (bodySpeed <= 1.f)
            return 1.f;
        return (armsGroup.starts_with("run") ? 222.857f : 154.064f) / bodySpeed;
    }
}

#endif
