// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1202: host unit test of the blood contact point (mwmp/hitcontact.hpp).
//   c++ -std=c++17 -I.. hitcontact_test.cpp && ./a.out
// -DOLD_FORMULA runs the same checks against the old getHitContact plane (they fail).
#include "hitcontact.hpp"

#include <cmath>
#include <cstdio>
#include <initializer_list>

using namespace MWMP::HitContact;

static int checks = 0, failed = 0;
#define CHECK(c)                                                                                                       \
    do                                                                                                                 \
    {                                                                                                                  \
        ++checks;                                                                                                      \
        if (!(c))                                                                                                      \
        {                                                                                                              \
            ++failed;                                                                                                  \
            std::printf("FAIL line %d: %s\n", __LINE__, #c);                                                           \
        }                                                                                                              \
    } while (0)

static P3 contact(P3 feet, float yaw, P3 h, P3 att, float side, float height)
{
#ifdef OLD_FORMULA
    // combat.cpp:939-945 before the fix (side = xOffset, height = zOffset).
    P3 d{ att.x - feet.x, att.y - feet.y, att.z - feet.z };
    float l = std::sqrt(d.x * d.x + d.y * d.y + d.z * d.z);
    P3 p{ feet.x + d.x / l * h.y, feet.y + d.y / l * h.y, feet.z + d.z / l * h.y };
    p.x += h.x * 2.f * side;
    p.z += h.z * 2.f * height;
    (void)yaw;
    return p;
#else
    return bodyContact(feet, yaw, h, P3{ att.x - feet.x, att.y - feet.y, 0.f }, side, height);
#endif
}

// Inside the body ellipse (local frame), with a little float slack.
static bool onBody(P3 p, P3 feet, float yaw, P3 h)
{
    float dx = p.x - feet.x, dy = p.y - feet.y;
    float c = std::cos(yaw), s = std::sin(yaw);
    float lx = dx * c - dy * s, ly = dx * s + dy * c;
    return (lx / h.x) * (lx / h.x) + (ly / h.y) * (ly / h.y) <= 1.001f && p.z >= feet.z
        && p.z <= feet.z + 2.f * h.z + 0.01f;
}

int main()
{
    const P3 feet{ 1000.f, 2000.f, 50.f };
    const P3 guar{ 40.f, 110.f, 60.f }; // narrow across, long along (yaw 0 faces +y)

    // Flank blow (attacker to the east): old point is 110 u out, guar is 40 u wide.
    P3 p = contact(feet, 0.f, guar, P3{ 1300.f, 2000.f, 50.f }, 0.f, 0.6f);
    CHECK(onBody(p, feet, 0.f, guar));
    CHECK(std::fabs(p.x - feet.x) <= 40.f);

    // Same guar turned 90 degrees: now a blow from the north hits its flank.
    const float q = 1.5707963f;
    p = contact(feet, q, guar, P3{ 1000.f, 2300.f, 50.f }, 0.f, 0.6f);
    CHECK(onBody(p, feet, q, guar));
    CHECK(std::fabs(p.y - feet.y) <= 40.f);

    // Head-on blow keeps reaching the snout region (not shrunk to the width).
    p = contact(feet, 0.f, guar, P3{ 1000.f, 2400.f, 50.f }, 0.f, 0.6f);
    CHECK(p.y - feet.y > 80.f);

    // Diagonal, full side offset: still on the body.
    for (float side : { -0.5f, 0.5f })
        for (float a = 0.f; a < 6.28f; a += 0.39f)
        {
            p = contact(feet, 0.3f, guar, P3{ feet.x + 300.f * std::sin(a), feet.y + 300.f * std::cos(a), 50.f },
                side, 0.5f);
            CHECK(onBody(p, feet, 0.3f, guar));
        }

    // Round actor (NPC): unchanged shape of the old idea, point at ~0.85 r.
    const P3 npc{ 29.f, 29.f, 64.f };
    p = contact(feet, 0.f, npc, P3{ 1300.f, 2000.f, 50.f }, 0.f, 0.5f);
    CHECK(std::fabs(p.x - feet.x - 29.f * 0.85f) < 0.01f);
    CHECK(std::fabs(p.z - (feet.z + 64.f)) < 0.01f);

    // Projectile: a corner hit / over-the-back hit is pulled onto the body; an inside one is kept.
    P3 r = pullOntoBody(P3{ feet.x + 40.f, feet.y + 110.f, feet.z + 120.f }, feet, 0.f, guar);
    CHECK(onBody(r, feet, 0.f, guar));
    CHECK(r.z <= feet.z + 2.f * guar.z * 0.85f + 0.01f);
    P3 in{ feet.x + 10.f, feet.y + 20.f, feet.z + 40.f };
    r = pullOntoBody(in, feet, 0.f, guar);
    CHECK(r.x == in.x && r.y == in.y && r.z == in.z);

    // Degenerate: attacker on top of the victim, zero extents: finite, no NaN.
    p = bodyContact(feet, 0.f, P3{ 0.f, 0.f, 0.f }, P3{ 0.f, 0.f, 0.f }, 0.f, 0.5f);
    CHECK(std::isfinite(p.x) && std::isfinite(p.y) && std::isfinite(p.z));

    std::printf("%d checks, %d failed\n", checks, failed);
    return failed ? 1 : 0;
}
