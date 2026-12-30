// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_LOWWIND_H
#define OPENMW_MWRENDER_LOWWIND_H

#include <cmath>

// OT3-1337: which way the wind near the ground blows, for the smoke. The game has no wind with a direction, only things
// that fly: ash and blight away from Red Mountain, the blizzard and all clouds north, and rain slants south. Smoke goes
// the way of whatever flies beside it. Plain numbers: server/test/plumewind.test.ts runs them for all ten weathers.
namespace MWRender::LowWind
{
    struct Way
    {
        float mX, mY;
    };

    /// The slant of the rain about the x axis; below 0 the drops drift south.
    inline float rainAngle(float windSpeed)
    {
        return -std::atan(windSpeed / 50.f);
    }

    /// \param rain how the drops move, while \a raining
    /// \param storm the way of the storm, and of the clouds
    /// \return that way, as long as \a strength
    inline Way of(bool raining, Way rain, Way storm, float strength)
    {
        const Way way = raining ? rain : storm;
        const float length = std::sqrt(way.mX * way.mX + way.mY * way.mY);
        if (!(length > 0.f))
            return { 0.f, 0.f };
        return { way.mX / length * strength, way.mY / length * strength };
    }
}

#endif
