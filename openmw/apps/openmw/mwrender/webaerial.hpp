// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWRENDER_WEBAERIAL_H
#define OPENMW_MWRENDER_WEBAERIAL_H

#include <algorithm>
#include <cmath>

// OT3-1186 (E1, with OT3-1119 folded in): the height-aware exponential AERIAL HAZE under the land fog.
//
// The web's land fog is linear and ends at the weather's visibility (OT3-917/OT3-958), so in the light
// weathers (Clear, Cloudy, Overcast: 68% of the game's weather) 99% of the land carried no haze, where
// vanilla hazed every hill past ~2,200 units. The linear fog stays as the cap that hides the vista's edge,
// and an exponential haze is multiplied in (files/shaders/compatibility/fog.glsl, aerialHazeFactor):
//
//   haze = 1 - (1 - fogLinear) * exp(-sigma * max(0, d - d0) * rho)
//
// sigma and d0 scale with the weather's unclipped visibility V = dlFactor * (1 - dlOffset) * E, so every
// weather keeps its own look; rho is the mean density along the ray in an exponential atmosphere of scale
// height H around the median land height (1300 units), so valleys hold haze and the far hills from a
// peak stay clear. The night's thicker Morrowind.ini land fog depth (Foggy 1.9x) scales sigma.
// This header is pure (no OSG, no settings): the engine and the host test share it, and the shader
// mirrors aerialRho/aerialHaze line for line.
namespace MWRender::WebAerial
{
    constexpr float kRefVisibility = 24576.f; // the page's [Fog] distant land fog end (OT3-958)
    constexpr float kSigmaRef = 3.43e-5f; // per unit, at the reference visibility
    constexpr float kStartRef = 1024.f; // no haze nearer than this at the reference visibility
    constexpr float kMedianLand = 1300.f; // median LAND height of Vvardenfell, units
    constexpr float kRhoMax = 3.f;

    struct Params
    {
        float mSigma = 0.f; // 0 = off (interiors, underwater, the setting off)
        float mStart = 0.f;
        float mHeight = 1800.f;
    };

    // The scale height H per weather (WeatherManager's index order, weather.cpp addWeather): low and
    // thick in Foggy (valley mist), tall in the storms (the ash and blight are carried high).
    inline float heightForWeather(int weather)
    {
        switch (weather)
        {
            case 2: // Foggy
                return 700.f;
            case 4: // Rain
            case 5: // Thunderstorm
            case 8: // Snow
            case 9: // Blizzard
                return 2500.f;
            case 6: // Ashstorm
            case 7: // Blight
                return 3000.f;
            default: // Clear, Cloudy, Overcast
                return 1800.f;
        }
    }

    // fogDepthRatio: the weather's land fog depth at this hour over its day depth (1 by day).
    inline Params params(float dlFactor, float dlOffset, float landFogEnd, float fogDepthRatio, float height)
    {
        Params p;
        const float v = dlFactor * (1.f - dlOffset) * landFogEnd;
        if (!(v > 1.f) || !(height > 0.f))
            return p;
        const float ratio = std::clamp(std::isfinite(fogDepthRatio) ? fogDepthRatio : 1.f, 0.5f, 3.f);
        p.mSigma = kSigmaRef * (kRefVisibility / v) * ratio;
        p.mStart = kStartRef * v / kRefVisibility;
        p.mHeight = height;
        return p;
    }

    // Mean density along the ray from the eye (zc) to the surface (zp, clamped at sea level).
    inline float rho(float zc, float zp, float h)
    {
        const float dz = std::max(zp, 0.f) - zc;
        const float a = dz / h;
        const float shape = std::abs(a) < 1e-3f ? 1.f - 0.5f * a : (1.f - std::exp(-a)) / a;
        return std::min(std::exp(-(zc - kMedianLand) / h) * shape, kRhoMax);
    }

    // The fog value after the haze (fogLinear: the linear land fog's value at this distance).
    inline float haze(float fogLinear, float dist, float zc, float zp, const Params& p)
    {
        if (p.mSigma <= 0.f)
            return fogLinear;
        const float t = std::exp(-p.mSigma * std::max(0.f, dist - p.mStart) * rho(zc, zp, p.mHeight));
        return 1.f - (1.f - fogLinear) * t;
    }
}

#endif
