// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_COMPONENTS_SCENEUTIL_SKYCURVE_H
#define OPENMW_COMPONENTS_SCENEUTIL_SKYCURVE_H

// OT3-1209, OT3-1225: what files/shaders/lib/sky/horizon.glsl is handed. Pure functions (no OSG, no settings), run by
// server/test/skycurve.test.ts together with that file.

#include <algorithm>
#include <cmath>

namespace SceneUtil::SkyCurve
{
    /// The weather's sky colour as one whole number 0xRRGGBB, for a uniform that is there and read by nobody
    /// (osg_Fog_density). Never 0, which is "off": black is 1.
    inline float number(float red, float green, float blue)
    {
        const auto byte = [](float v) { return std::floor(std::clamp(v, 0.f, 1.f) * 255.f + 0.5f); };
        return std::max(byte(red) * 65536.f + byte(green) * 256.f + byte(blue), 1.f);
    }

    /// How strongly the sun's light glows in the air, 0 to 1. \param glareView the weather's share of direct sun
    /// \param daylight 0 at sunrise and nightfall, 1 at the middle of the day, 0 by night (WeatherManager's glareFade)
    inline float glow(float glareView, float daylight)
    {
        // Full within half an hour of the sun's being up, and less the higher it stands: a low sun's light
        // comes through more air.
        const float risen = std::clamp(daylight / 0.06f, 0.f, 1.f);
        return std::clamp(glareView, 0.f, 1.f) * risen * (1.f - 0.7f * std::clamp(daylight, 0.f, 1.f));
    }
}

#endif
