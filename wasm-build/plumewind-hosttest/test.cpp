// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1337, OT3-1342: one plume, run as the engine runs it (server/test/plumewind.test.ts feeds the NIF's numbers).
// In:  up gravity size life windX windY t0   Out: height, drift along x and y, drift at half its life, size at half its life and at its end
// With an argument, the wind of a weather. In: raining, its wind speed, the wind strength of the rain's slant (WeatherManager:
// 8 times the first, wavering), the way of the storm   Out: how the drops drift along y, windX windY
#include <apps/openmw/mwrender/lowwind.hpp>
#include <components/nifosg/plumemath.hpp>

#include <cstdio>

int main(int argc, char**)
{
    if (argc > 1)
    {
        int raining;
        float strength, slant, stormX, stormY;
        while (std::scanf("%d %f %f %f %f", &raining, &strength, &slant, &stormX, &stormY) == 5)
        {
            const float drift = 800.f * std::sin(MWRender::LowWind::rainAngle(slant)); // SkyManager::updateRainParameters
            const MWRender::LowWind::Way w
                = MWRender::LowWind::of(raining != 0, { 0.f, drift }, { stormX, stormY }, strength);
            std::printf("%.3f %.3f %.3f\n", raining ? drift : 0.f, w.mX, w.mY);
        }
        return 0;
    }
    float up, gravity, size, life, windX, windY;
    double t0;
    while (std::scanf("%f %f %f %f %f %f %lf", &up, &gravity, &size, &life, &windX, &windY, &t0) == 7)
    {
        float x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = up, halfX = 0, halfY = 0, age = 0;
        const float dt = 1.f / 60.f;
        for (; age < life; age += dt)
        {
            const NifOsg::PlumeMath::Push p = NifOsg::PlumeMath::push(windX, windY, t0 + age, 5000.f, -9000.f);
            vx += p.mX * dt, vy += p.mY * dt, vz += gravity * dt;
            x += vx * dt, y += vy * dt, z += vz * dt;
            if (age < life / 2)
                halfX = x, halfY = y;
        }
        std::printf("%.2f %.2f %.2f %.2f %.2f %.2f %.2f\n", z, x, y, halfX, halfY,
            NifOsg::PlumeMath::puffSize(size, life / 2, life), NifOsg::PlumeMath::puffSize(size, life, life));
    }
}
