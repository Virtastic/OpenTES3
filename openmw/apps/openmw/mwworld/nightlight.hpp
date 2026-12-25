// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef GAME_MWWORLD_NIGHTLIGHT_H
#define GAME_MWWORLD_NIGHTLIGHT_H

#include <algorithm>
#include <cmath>

/// OT3-1142, OT3-1331: THE NIGHT'S LIGHT COMES FROM MASSER. Morrowind lights the night with a second, unseen sun
/// that crosses the sky whatever the moons do: shadows point away from nothing (median 51 degrees off Masser), lie
/// flat for a fifth of the night and are as hard with no moon up. With [Shaders] web moon light the light stands where
/// Masser is and is as direct as the moon is full. While Masser is down or new (half of the night) it is soft sky light:
/// no shadow, so SceneUtil::SunShadowGate skips the shadow pass. The colour stays the weather's, and open ground is never darker than it was (keepGround).
/// Secunda alone (3% of the night) counts as no moon: it has an eighth of the light, and the light never jumps.
/// Plain floats: wasm-build/nightlight-hosttest compiles this file by itself.
namespace MWWorld::NightLight
{
    struct Light
    {
        float mX = 0.f, mY = 0.f, mZ = 1.f; // toward the light, unit length
        float mDirectness = 0.f; // 1 a full moon's beam .. 0 sky light only
    };

    /// MWRender::MoonState::Phase: Full, waning to New (4), waxing back.
    inline float litShare(int phase)
    {
        return phase >= 0 && phase < 8 ? std::abs(phase - 4) / 4.f : 0.f;
    }

    /// The angles are MoonState's, in degrees; the direction is the one MWRender::Moon::setState puts the disc at, but
    /// it passes 10 degrees beside the zenith Masser goes through: within 8 degrees of straight up the shadow map swaps
    /// its axes (MWShadowTechnique::computeShadowCameraSettings), a jump of every shadow edge twice a night.
    inline Light fromMoon(float rotationFromHorizon, float rotationFromNorth, float alpha, int phase)
    {
        constexpr float radians = 3.14159265f / 180.f;
        const float up = rotationFromHorizon * radians, north = rotationFromNorth * radians;
        Light out;
        out.mDirectness = std::clamp(alpha, 0.f, 1.f) * litShare(phase);
        if (out.mDirectness == 0.f)
            return out; // from overhead, for what does not read the directness (the sea's foam)
        const float beside = 0.18f * std::sin(up) * std::sin(up), length = std::sqrt(1.f + beside * beside);
        out.mX = (-std::cos(up) * std::sin(north) + beside * std::cos(north)) / length;
        out.mY = (std::cos(up) * std::cos(north) + beside * std::sin(north)) / length;
        out.mZ = std::sin(up) / length;
        return out;
    }

    /// What open ground gets of the light: a beam by its height, and the sky's share for what is not direct
    /// (files/shaders/lib/light/skylight.glsl sunSkySplit, SKYLIGHT_FILL).
    inline float onGround(float up, float directness)
    {
        return std::max(up, 0.f) * directness + 0.75f * (1.f - directness);
    }

    /// The unseen sun stood almost overhead round midnight, where Masser is lower or down: the light is turned up by
    /// what open ground would lose, at most a third with Masser down. 1 where it loses nothing (most of the night).
    /// glare: the weather's share of direct light, which was the unseen sun's directness.
    inline float keepGround(float unseenUp, float glare, float moonUp, float directness)
    {
        return std::max(1.f, onGround(unseenUp, glare) / onGround(moonUp, directness));
    }

    /// 0 at sunrise and at nightfall, 1 from half an hour away: the light changes place there, unseen.
    inline float handover(float hour, float sunrise, float nightfall)
    {
        const auto apart = [hour](float at) {
            const float d = std::abs(hour - at);
            return std::min(d, 24.f - d);
        };
        return std::min(1.f, std::min(apart(sunrise), apart(nightfall)) / 0.5f);
    }
}

#endif
