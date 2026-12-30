#ifndef GAME_MWWORLD_DOORVIEW_H
#define GAME_MWWORLD_DOORVIEW_H

#include <cmath>
#include <numbers>

namespace MWWorld
{
    /// Finding 2900: how far down somebody looks who comes through a door (radians, > 0 is down). Six doors of the
    /// retail files name it as a full turn or most of one (343, 354, 360 degrees), which the limit of a body's pitch
    /// (World::rotateObject) cut to straight down, or lay the arrival on its face or its back (90, 180).
    inline float doorPitch(float named)
    {
        constexpr double turn = 2 * std::numbers::pi;
        const double pitch = std::remainder(static_cast<double>(named), turn);
        constexpr double straight = 80 * std::numbers::pi / 180; // no doorway is meant to be left like that
        return std::abs(pitch) < straight ? static_cast<float>(pitch) : 0.f;
    }
}

#endif
