// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1142: where the night's light stands and how direct it is (openmw/apps/openmw/mwworld/nightlight.hpp).
#include <apps/openmw/mwworld/nightlight.hpp>

#include <cstdio>

using namespace MWWorld::NightLight;

static int failures = 0;
#define CHECK(c)                                                                                                      \
    do                                                                                                                \
    {                                                                                                                 \
        if (!(c))                                                                                                     \
        {                                                                                                             \
            ++failures;                                                                                               \
            std::printf("FAIL line %d: %s\n", __LINE__, #c);                                                          \
        }                                                                                                             \
    } while (0)

static bool near(float a, float b)
{
    return std::abs(a - b) < 1e-4f;
}

int main()
{
    // Full, waning gibbous, third quarter, waning crescent, new, waxing back.
    const float lit[] = { 1.f, 0.75f, 0.5f, 0.25f, 0.f, 0.25f, 0.5f, 0.75f };
    for (int i = 0; i < 8; ++i)
        CHECK(near(litShare(i), lit[i]));
    CHECK(litShare(8) == 0.f && litShare(-1) == 0.f); // Unspecified

    // Masser rises at one side, 35 degrees round from north, stands highest at 90 and sets opposite. The light stands
    // where the disc is, within 10.5 degrees, and never so high that the shadow map swaps its axes (0.99).
    const Light rising = fromMoon(45.f, 35.f, 1.f, 0), setting = fromMoon(135.f, 35.f, 1.f, 0);
    CHECK(rising.mX < -0.2f && rising.mY > 0.5f && setting.mX > 0.2f && setting.mY < -0.4f);
    Light last = fromMoon(39.5f, 35.f, 1.f, 0);
    for (float a = 40.f; a <= 140.f; a += 0.5f)
    {
        const Light l = fromMoon(a, 35.f, 1.f, 0);
        CHECK(near(l.mX * l.mX + l.mY * l.mY + l.mZ * l.mZ, 1.f));
        CHECK(l.mZ > 0.63f && l.mZ < 0.986f); // never flat on the land either, as the unseen sun was at 20:00 and 06:00
        const float up = a * 3.14159265f / 180.f, north = 35.f * 3.14159265f / 180.f;
        const float disc = -std::cos(up) * std::sin(north) * l.mX + std::cos(up) * std::cos(north) * l.mY + std::sin(up) * l.mZ;
        CHECK(disc > 0.9832f);
        CHECK(l.mX * last.mX + l.mY * last.mY + l.mZ * last.mZ > 0.9998f); // no jump: under 1.1 degrees for half a degree of moon
        last = l;
    }

    CHECK(near(rising.mDirectness, 1.f) && near(fromMoon(45.f, 35.f, 0.5f, 2).mDirectness, 0.25f));
    // No moon up, or a new one: soft light from overhead, no direct share, so no shadow pass.
    for (const Light& l : { fromMoon(0.f, 35.f, 0.f, 0), fromMoon(60.f, 35.f, 1.f, 4) })
        CHECK(l.mDirectness == 0.f && l.mX == 0.f && l.mY == 0.f && l.mZ == 1.f);

    // The night never gets darker on open ground than it was under the unseen sun, whatever the hour, moon and weather,
    // and is never lifted by more than that takes: a third at midnight without a moon, nothing at nightfall.
    CHECK(near(onGround(0.98f, 1.f), 0.98f) && near(onGround(0.98f, 0.f), 0.75f) && near(onGround(-0.2f, 1.f), 0.f));
    for (float glare : { 1.f, 0.5f, 0.f })
        for (float before = 0.f; before < 0.99f; before += 0.01f)
            for (float a = 0.f; a <= 180.f; a += 5.f)
                for (int phase = 0; phase < 8; ++phase)
                {
                    const Light l = fromMoon(a, 35.f, a >= 40.f && a <= 140.f ? 1.f : 0.f, phase);
                    const float directness = glare * l.mDirectness, lift = keepGround(before, glare, l.mZ, directness);
                    const float now = onGround(l.mZ, directness), was = onGround(before, glare);
                    CHECK(lift >= 1.f && lift < 1.56f && now * lift > was - 1e-4f);
                    CHECK(now < was || lift == 1.f);
                }
    CHECK(near(keepGround(0.983f, 1.f, 1.f, 0.f), 0.983f / 0.75f) && keepGround(0.f, 1.f, 1.f, 0.f) == 1.f);

    CHECK(handover(20.f, 6.f, 20.f) == 0.f && handover(6.f, 6.f, 20.f) == 0.f);
    CHECK(near(handover(20.25f, 6.f, 20.f), 0.5f) && near(handover(5.75f, 6.f, 20.f), 0.5f));
    CHECK(handover(23.f, 6.f, 20.f) == 1.f && handover(12.f, 6.f, 20.f) == 1.f);
    CHECK(near(handover(0.1f, 6.f, 23.9f), 0.4f)); // round midnight

    std::printf("%d failure(s)\n", failures);
    return failures ? 1 : 0;
}
