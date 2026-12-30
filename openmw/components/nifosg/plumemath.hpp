// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_NIFOSG_PLUMEMATH_H
#define OPENMW_COMPONENTS_NIFOSG_PLUMEMATH_H

#include <algorithm>
#include <cmath>

// OT3-1337, OT3-1342: how the wind bends smoke, and how smoke spreads. Plain numbers, so that a test on the host can
// run them (wasm-build/plumewind-hosttest). A puff only ever speeds up downwind: a plume leaves its chimney straight up
// and bends over as it climbs. The wind is the weather's (0.1 clear, 0.8 ashstorm, 0.9 blight and blizzard), its way that
// of whatever flies in it (SkyManager::getLowWind), and the gusts swell with the grass's (files/shaders/lib/util/
// windsway.glsl). Each client counts its own time: two players who stand together see the same strength and about the same
// way, not the same gusts.
namespace NifOsg::PlumeMath
{
    /// Units per second squared, for a wind of 1.
    constexpr float sWindPull = 240.f;
    /// The slow curl that keeps a plume from being a ruler: some in still air, more in wind.
    constexpr float sCurl = 18.f;
    constexpr float sCurlWind = 50.f;
    /// How much wider than at its birth a puff is when it is gone.
    constexpr float sSpread = 1.f;
    /// Seconds in which smoke follows a wind that turns (a storm that arrives turns it at once).
    constexpr float sTurnTime = 2.f;

    struct Push
    {
        float mX, mY;
    };

    /// The push, in the world, on every puff of the plume at (x, y).
    /// \param windX, windY the wind: its direction, as long as it is strong
    /// \param time what the shaders call osg_SimulationTime
    inline Push push(float windX, float windY, double time, float x, float y)
    {
        const float strength = std::sqrt(windX * windX + windY * windY);
        // Whole turns taken off in double: after hours of play a float has no hundredths of a second left.
        const auto wave = [time](double speed, float place) {
            return static_cast<float>(std::sin(std::fmod(speed * time, 6.283185307179586) + place));
        };
        const float gust = 1.f + 0.3f * wave(0.4, -(0.0008f * x + 0.0006f * y));
        const float curl = sCurl + sCurlWind * strength;
        return { sWindPull * gust * windX + curl * wave(1.7, 0.013f * x), sWindPull * gust * windY + curl * wave(1.3, 0.017f * y) };
    }

    /// One step of the wind the smoke feels toward the weather's.
    inline float follow(float now, float target, float dt)
    {
        return target + (now - target) * std::exp(-std::max(dt, 0.f) / sTurnTime);
    }

    /// The size of a puff born with \a size.
    inline float puffSize(float size, float age, float lifeTime)
    {
        return size * (1.f + sSpread * (lifeTime > 0.f ? std::clamp(age / lifeTime, 0.f, 1.f) : 0.f));
    }
}

#endif
