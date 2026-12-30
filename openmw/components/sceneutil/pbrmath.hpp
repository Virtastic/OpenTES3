// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_PBRMATH_H
#define OPENMW_COMPONENTS_SCENEUTIL_PBRMATH_H

// OT3-1199/1208/1216/1227/1243/1261: the PBR-lite maths, in plain C++ so the host test can check
// it, line for line the same as files/shaders/lib/light/pbrlite.glsl (the GLSL the scene draws with,
// on WebGL2 and, translated, on WebGPU). Change one, change the other: pbrlite.test.ts compares
// the constants of the two.

#include <algorithm>
#include <cmath>

namespace SceneUtil::Pbr
{
    constexpr float kPi = 3.14159265358979f;

    /// G1 sphere lights (Karis 2013): every point light is treated as a sphere of this radius.
    constexpr float kLightRadius = 8.f;
    /// G1 specular AA (Kaplanyan and Hill 2016): the most the screen-space normal change may add to alpha^2.
    constexpr float kSpecAAMax = 0.18f;
    /// OT3-1216: seconds of rain to soak (0 -> 1) and to dry (1 -> 0).
    constexpr float kWetRiseSeconds = 30.f;
    constexpr float kDrySeconds = 180.f;
    /// OT3-1216: a soaked, up-facing surface: roughness pulled to kWetRoughness, albedo darkened by kWetDarken.
    constexpr float kWetRoughness = 0.15f;
    constexpr float kWetDarken = 0.25f;
    /// OT3-1243 (G2): light through glass, strength and lobe exponent.
    constexpr float kGlassTransmit = 0.6f;
    constexpr float kGlassLobe = 4.f;
    /// OT3-1313 (M3): the NIF sphere map's colour scale under PBR-lite.
    constexpr float kEnvMapScale = 2.5f;

    inline float saturate(float x)
    {
        return std::clamp(x, 0.f, 1.f);
    }

    /// GGX / Trowbridge-Reitz normal distribution; alpha = roughness^2.
    inline float ggxD(float NdotH, float alpha)
    {
        const float a2 = alpha * alpha;
        const float d = NdotH * NdotH * (a2 - 1.f) + 1.f;
        return a2 / (kPi * d * d);
    }

    /// Smith-Schlick visibility V = G / (4 NdotL NdotV), k = alpha / 2.
    inline float smithVis(float NdotL, float NdotV, float alpha)
    {
        const float k = alpha * 0.5f;
        const float gl = NdotL * (1.f - k) + k;
        const float gv = NdotV * (1.f - k) + k;
        return 0.25f / std::max(gl * gv, 1e-4f);
    }

    /// OT3-2885: the most a surface reflects at a grazing angle with [Shaders] web dull edge; without, 1.
    inline float grazing(float f0, float alpha)
    {
        return std::max(1.f - std::sqrt(alpha), f0);
    }

    /// Schlick's Fresnel.
    inline float schlick(float f0, float VdotH, float edge = 1.f)
    {
        const float m = 1.f - saturate(VdotH);
        const float m2 = m * m;
        return f0 + (edge - f0) * (m2 * m2 * m);
    }

    /// The specular a light of unit colour adds: pi * D * V * F * NdotL (pi because the engine's
    /// diffuse is albedo * light * NdotL without the 1/pi, so both terms are in one unit).
    inline float specular(float NdotH, float NdotL, float NdotV, float VdotH, float alpha, float f0, bool dullEdge = false)
    {
        if (NdotL <= 0.f)
            return 0.f;
        return kPi * ggxD(NdotH, alpha) * smithVis(NdotL, NdotV, alpha)
            * schlick(f0, VdotH, dullEdge ? grazing(f0, alpha) : 1.f) * NdotL;
    }

    /// G1: alpha widened for a sphere light of kLightRadius at `distance`.
    inline float sphereAlpha(float alpha, float distance)
    {
        return std::min(1.f, alpha + kLightRadius / (2.f * std::max(distance, 1.f)));
    }

    /// G1: alpha^2 widened by the normal's screen-space change (sum of |dN/dx|^2 + |dN/dy|^2).
    inline float specAAAlpha(float alpha, float normalChange2)
    {
        const float a2 = alpha * alpha + std::min(2.f * 0.25f * normalChange2, kSpecAAMax);
        return std::sqrt(std::min(a2, 1.f));
    }

    /// OT3-1208: Karis' analytic environment BRDF for mobile (scale and bias of f0).
    inline float envBRDF(float f0, float roughness, float NdotV)
    {
        const float c0[4] = { -1.f, -0.0275f, -0.572f, 0.022f };
        const float c1[4] = { 1.f, 0.0425f, 1.04f, -0.04f };
        float r[4];
        for (int i = 0; i < 4; ++i)
            r[i] = roughness * c0[i] + c1[i];
        const float a004 = std::min(r[0] * r[0], std::exp2(-9.28f * NdotV)) * r[0] + r[1];
        const float A = -1.04f * a004 + r[2];
        const float B = 1.04f * a004 + r[3];
        return f0 * A + B;
    }

    /// OT3-1208: the sky/horizon/ground hemisphere by the reflection's world up component.
    inline float hemisphere(float Rz, float sky, float horizon, float ground)
    {
        const float up = horizon + (sky - horizon) * saturate(2.f * Rz);
        const float t = saturate((Rz + 0.3f) / 0.3f);
        const float s = t * t * (3.f - 2.f * t); // smoothstep(-0.3, 0, Rz)
        return ground + (up - ground) * s;
    }

    /// OT3-1216: one step of the wetness ramp. `rain` 0..1 is the weather's rain (its transition
    /// factor included); wetness rises towards it over kWetRiseSeconds and dries over kDrySeconds.
    inline float wetnessStep(float wetness, float rain, float dt)
    {
        rain = saturate(rain);
        if (wetness < rain)
            return std::min(rain, wetness + dt / kWetRiseSeconds);
        return std::max(rain, wetness - dt / kDrySeconds);
    }

    /// The change of the rain within ONE frame that is no weather's own: a weather brings its rain in from nothing over tens of
    /// seconds (MWWorld::WeatherManager), so a larger one is a door, a journey or a login.
    constexpr float kRainJump = 0.25f;

    /// The wetness when the place may have changed with this frame. Into a rain that is already falling: as wet as the rain
    /// makes it, at once; it has fallen here all along. Out of it under another sky (`exposed` and `wasExposed`: outdoors both
    /// before and now): as dry as the place is. Everything else is the ramp, indoors too (the street dries meanwhile).
    inline float wetnessAt(float wetness, float lastRain, float rain, bool wasExposed, bool exposed, float dt)
    {
        const float jump = saturate(rain) - saturate(lastRain);
        if (exposed && (jump > kRainJump || (wasExposed && jump < -kRainJump)))
            return saturate(rain);
        return wetnessStep(wetness, rain, dt);
    }

    /// OT3-1216: how wet a surface reads: the world's wetness, where the surface is exposed (an
    /// exterior with a sky), the class wets, and it faces up (world-space normal z).
    inline float surfaceWet(float wetness, bool exposed, float classWet, float normalZ)
    {
        if (!exposed)
            return 0.f;
        const float t = saturate((normalZ - 0.3f) / 0.6f);
        return wetness * classWet * t * t * (3.f - 2.f * t); // smoothstep(0.3, 0.9, up)
    }
}

#endif
