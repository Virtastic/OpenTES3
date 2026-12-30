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
/// no shadow, so SceneUtil::SunShadowGate skips the shadow pass. The colour stays the weather's, and open ground is never darker than under the unseen sun (keepGround),
/// which [Shaders] web low night puts lower (unseenHeight).
/// Secunda alone (3% of the night) counts as no moon: it has an eighth of the light, and the light never jumps.
/// Plain floats: wasm-build/nightlight-hosttest compiles this file by itself.
namespace MWWorld::NightLight
{
    struct Light
    {
        float mX = 0.f, mY = 0.f, mZ = 1.f; // toward the light, unit length
        float mDirectness = 0.f; // 1 a full moon's beam .. 0 sky light only
        float mBesideX = 0.f, mBesideY = 1.f; // level, square to the moon's path: the shadow map's axis (OT3-3283)
    };

    /// MWRender::MoonState::Phase: Full, waning to New (4), waxing back.
    inline float litShare(int phase)
    {
        return phase >= 0 && phase < 8 ? std::abs(phase - 4) / 4.f : 0.f;
    }

    /// OT3-3617, [Shaders] web moon soft: how much of the moon's light is a beam. All of it leaves the shade of a house nothing: under a
    /// full moon it was darker than on a night without one. The rest comes from the whole sky, as it does then.
    inline constexpr float sSoftBeam = 0.6f;

    /// The angles are MoonState's, in degrees; the direction is the one MWRender::Moon::setState puts the disc at, but
    /// it passes 10 degrees beside the zenith Masser goes through: the bearing of a light straight
    /// overhead swings round at once. (The shadow map no longer turns with it: mBesideX.)
    inline Light fromMoon(float rotationFromHorizon, float rotationFromNorth, float alpha, int phase)
    {
        constexpr float radians = 3.14159265f / 180.f;
        const float up = rotationFromHorizon * radians, north = rotationFromNorth * radians;
        Light out;
        out.mDirectness = std::clamp(alpha, 0.f, 1.f) * litShare(phase);
        if (out.mDirectness == 0.f)
            return out; // from overhead, for what does not read the directness (the sea's foam)
        out.mBesideX = std::cos(north);
        out.mBesideY = std::sin(north);
        const float beside = 0.18f * std::sin(up) * std::sin(up), length = std::sqrt(1.f + beside * beside);
        out.mX = (-std::cos(up) * std::sin(north) + beside * std::cos(north)) / length;
        out.mY = (std::cos(up) * std::cos(north) + beside * std::sin(north)) / length;
        out.mZ = std::sin(up) / length;
        return out;
    }

    /// What open ground gets of the sun's colour from the sky where nothing is direct, at every hour
    /// (files/shaders/lib/light/skylight.glsl sunSkySplit, SKYLIGHT_FILL).
    inline constexpr float sSkyShare = 0.75f;

    /// OT3-3619, [Shaders] web low sky: the same at this hour of the original, whose light is a sun behind clouds too and
    /// stands lower towards evening: 0.8 of it at 13:00, 0.27 at 19:00. orbit: 1 in the east, 0 at the top, -1 in the west,
    /// as in WeatherManager::update, whose light stood at (400 orbit, -75, 100) in Morrowind. Never above the shader's.
    inline float skyOfHour(float orbit)
    {
        const float level = 400.f * orbit;
        return std::min(sSkyShare, 100.f / std::sqrt(level * level + 75.f * 75.f + 100.f * 100.f));
    }

    /// What open ground gets of the light: a beam by its height, and the sky's share for what is not direct.
    inline float onGround(float up, float directness, float sky = sSkyShare)
    {
        return std::max(up, 0.f) * directness + sky * (1.f - directness);
    }

    /// OT3-3619: the shader has one colour for the beam and the sky (sunSkySplit), so the sky's share alone sinks when the
    /// colour is turned down and the beam is given a larger part of it: mLight * mDirectness is the directness that came in.
    struct Sunk
    {
        float mLight; // the sun's colour times this
        float mDirectness; // the shader's sunDirectness
    };
    inline Sunk sinkSky(float directness, float sky)
    {
        const float light = directness + (1.f - directness) * sky / sSkyShare;
        return { light, directness / light };
    }

    /// The unseen sun stood almost overhead round midnight, where Masser is lower or down: the light is turned up by
    /// what open ground would lose, at most a third with Masser down. 1 where it loses nothing (most of the night).
    /// glare: the weather's share of direct light, which was the unseen sun's directness.
    /// sky: skyOfHour with web low sky; sinkSky turns the light down by it afterwards.
    inline float keepGround(float unseenUp, float glare, float moonUp, float directness, float sky = sSkyShare)
    {
        return std::max(1.f, onGround(unseenUp, glare, sky) / onGround(moonUp, directness, sky));
    }

    /// OT3-3778, [Shaders] web low night: how high the unseen sun of the night stands, of 400 to the side at nightfall. "match
    /// sunlight to sun" puts it where a disc would be, nearly overhead at 1:00; Morrowind's stood at 100 all night, so a clear
    /// 23:00 has 0.49 of its colour on open ground there and 0.81 here. share: 0 by day and at both ends of the night, or the light
    /// would jump there; 1 from half an hour into it (handover).
    inline float unseenHeight(float matched, float original, float share)
    {
        return matched + (original - matched) * share;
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
