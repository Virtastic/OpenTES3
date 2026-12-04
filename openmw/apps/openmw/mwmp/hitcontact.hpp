// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_HITCONTACT_H
#define OPENMW_MWMP_HITCONTACT_H

// OT3-1202 (BL1): THE BLOOD OF A BLOW LANDS ON THE BODY, NOT ON THE BOX.
//
// getHitContact (combat.cpp) put the contact point at halfExtents.y() along the line from the
// victim to the attacker, whatever the angle: on a guar, kagouti or nix-hound struck from the flank
// that is the length of the beast (its long axis), so the spray hung up to 1-2 m in the air beside
// it, and the box top (100% of height) floats over a low creature's back. The peer runs the same
// code, so every watcher sprayed there too (OT3-1220 relays the peer's point).
//
// The body is modelled as an ellipse in the victim's own frame (half-widths hx across, hy along,
// turned by its yaw), and the point goes on that ellipse in the attacker's direction, pulled in by
// `inset` so it sits on the hide rather than on the hull. No ray: zero extra cost per hit, and a
// creature with no physics shape still has its extents (the engine's default box).
// Pure math on floats so the host test (mwmp/test/hitcontact_test.cpp) needs no osg.

#include <cmath>

namespace MWMP::HitContact
{
    struct P3
    {
        float x, y, z;
    };

    // Radius of the ellipse (hx, hy) along the local unit direction (lx, ly).
    inline float ellipseRadius(float hx, float hy, float lx, float ly)
    {
        if (hx <= 0.f || hy <= 0.f)
            return 0.f;
        const float a = lx / hx, b = ly / hy;
        const float s = a * a + b * b;
        return s > 0.f ? 1.f / std::sqrt(s) : 0.f;
    }

    // A projectile's physics point, pulled onto the body when it lies outside the ellipse (the box
    // corners and the box top over a low back). Inside points are returned as they are.
    inline P3 pullOntoBody(P3 p, P3 feet, float yaw, P3 h, float inset = 0.85f, float topFrac = 0.85f)
    {
        float dx = p.x - feet.x, dy = p.y - feet.y;
        const float len = std::sqrt(dx * dx + dy * dy);
        P3 out = p;
        if (len > 1e-4f)
        {
            const float c = std::cos(yaw), s = std::sin(yaw);
            const float lx = (dx * c - dy * s) / len, ly = (dx * s + dy * c) / len;
            const float r = ellipseRadius(h.x, h.y, lx, ly) * inset;
            if (len > r)
            {
                out.x = feet.x + dx / len * r;
                out.y = feet.y + dy / len * r;
            }
        }
        const float top = feet.z + 2.f * h.z * topFrac;
        if (out.z > top)
            out.z = top;
        if (out.z < feet.z)
            out.z = feet.z;
        return out;
    }

    // feet: victim position (feet); yaw: its rot.z; h: its half extents; toAttacker: world vector
    // victim -> attacker (any length, z ignored); side in [-0.5, 0.5] (fraction of the body's
    // width across the line of the blow), height in [0, 1] (fraction of the full height).
    inline P3 bodyContact(P3 feet, float yaw, P3 h, P3 toAttacker, float side, float height,
        float inset = 0.85f)
    {
        float dx = toAttacker.x, dy = toAttacker.y;
        const float len = std::sqrt(dx * dx + dy * dy);
        if (len > 1e-4f)
        {
            dx /= len;
            dy /= len;
        }
        else
        {
            dx = 0.f;
            dy = 1.f;
        }
        const float c = std::cos(yaw), s = std::sin(yaw);
        // world -> victim local (x right, y forward; forward = (sin yaw, cos yaw)).
        const float lx = dx * c - dy * s, ly = dx * s + dy * c;
        const float r = ellipseRadius(h.x, h.y, lx, ly) * inset;
        const float rPerp = ellipseRadius(h.x, h.y, -ly, lx) * inset;
        // perpendicular in world: (-dy, dx); a side offset near the rim is pulled back onto the body.
        const P3 p{ feet.x + dx * r - dy * rPerp * side, feet.y + dy * r + dx * rPerp * side,
            feet.z + 2.f * h.z * height };
        return pullOntoBody(p, feet, yaw, h, inset, 1.f);
    }

}

#endif
