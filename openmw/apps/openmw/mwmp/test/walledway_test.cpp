// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver of walledway.hpp (finding 3856), run by server/test/walledway3856.test.ts.
#include "walledway.hpp"

#include <cstdio>
#include <vector>

using MWMP::WalledWay::Point;

namespace
{
    int sChecks = 0, sFailed = 0;
    void check(bool ok, const char* what)
    {
        ++sChecks;
        if (!ok)
        {
            ++sFailed;
            std::printf("FAILED: %s\n", what);
        }
    }

    /// An upright wall from a to b, from the floor to `top`.
    struct Wall
    {
        float ax, ay, bx, by, top;
        bool door = false;
    };

    float cross(float ax, float ay, float bx, float by)
    {
        return ax * by - ay * bx;
    }

    bool hits(const Wall& w, const Point& p, const Point& q)
    {
        const float rx = q.x - p.x, ry = q.y - p.y, sx = w.bx - w.ax, sy = w.by - w.ay;
        const float d = cross(rx, ry, sx, sy);
        if (d == 0.f)
            return false;
        const float t = cross(w.ax - p.x, w.ay - p.y, sx, sy) / d, u = cross(w.ax - p.x, w.ay - p.y, rx, ry) / d;
        return t >= 0.f && t <= 1.f && u >= 0.f && u <= 1.f && p.z + (q.z - p.z) * t <= w.top;
    }

    struct Room
    {
        std::vector<Wall> walls;
        mutable int asked = 0;
        bool operator()(const Point& a, const Point& b, bool doors) const
        {
            ++asked;
            for (const Wall& w : walls)
                if ((doors || !w.door) && hits(w, a, b))
                    return false;
            return true;
        }
    };
}

int main()
{
    using MWMP::WalledWay::straightOn;
    // The house of Ignatius Flaccus: the field at y -640, the robots south of it, their nearest points north of it.
    const Point steam{ 430, -771, 0 }, sphere{ -76, -749, 0 }, steamNode{ 438, -515, 0 }, sphereNode{ -3, -532, 0 };
    const Wall field{ -640, -640, 640, -640, 256 };
    {
        const Room room{ { field } };
        check(straightOn(steam, steamNode, sphere, 60, room), "the one robot goes straight at the other");
        check(straightOn(sphere, sphereNode, steam, 60, room), "and the other at the one");
        check(room.asked == 16, "eight rays each");
    }
    {
        const Room room{ {} };
        check(!straightOn(steam, steamNode, sphere, 60, room), "a way whose first leg is free is kept");
        check(room.asked == 1, "for one ray");
    }
    {
        const Room room{ { { -640, -640, 640, -640, 60 } } };
        check(!straightOn(steam, steamNode, sphere, 60, room), "a table before the first point is no wall");
    }
    {
        const Room room{ { field, { 200, -900, 200, -640, 256 } } };
        check(!straightOn(steam, steamNode, sphere, 60, room), "a wall between the two: the grid's way stays");
    }
    {
        const Room room{ { field, { 200, -900, 200, -640, 60 } } };
        check(!straightOn(steam, steamNode, sphere, 60, room), "nor over a railing");
    }
    {
        const Room room{ { field, { 200, -900, 200, -640, 256, true } } };
        check(!straightOn(steam, steamNode, sphere, 60, room), "nor through a door: the grid knows the doors");
    }
    {
        const Room room{ { field, { 200, -900, 200, -780, 256 } } };
        check(!straightOn(steam, steamNode, sphere, 100, room), "nor through a gap too narrow for the body");
        check(straightOn(steam, steamNode, sphere, 20, room), "a small one passes it");
    }
    {
        // Both pressed against the field: its face is a half width away.
        const Room room{ { field } };
        check(straightOn({ 434, -700, 0 }, steamNode, { 16, -700, 0 }, 60, room), "along the wall they lean on");
    }
    check(!straightOn(steam, steamNode, steam, 60, Room{ { field } }), "nowhere to go is no way");
    std::printf("%d checks, %d failed\n", sChecks, sFailed);
    return sFailed == 0 ? 0 : 1;
}
