// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_LAGREWIND_H
#define OPENMW_MWMP_LAGREWIND_H

// OT3-1063 finding 1919 (OT3-3089): WHERE THE ENEMY STOOD WHEN THE PLAYER SAW IT.
//
// The simulator strikes a player's blow where the enemy is. The player strikes at its picture, which is a round trip
// and a little older: at 500 ms an enemy that runs away is some 200 u further than it looks, and no blow at it lands.
// meleelag.hpp forgives 64 u at most, for everybody. More of that would be a longer reach at anything that moves, for
// players on a good line too.
//
// So the simulator remembers where each NPC and creature stood in the last second, and a blow of a player on a slow line
// also counts when the enemy was in reach at one of those places. What bounds it:
//  - the time is the player's own line as THE SERVER measured it ([rules] forgivenLineMs, off by default;
//    server/src/core/lines.ts), nothing the page says, and never more than kLineMost. Under kLineLeast nothing changes.
//    A page can answer the server late and so look slower than it is: it gains what a slow line has, no more;
//  - a place counts only if the enemy really stood there. Whoever stands still gives nothing;
//  - never further than kMostShift from where the enemy is now, and never through a wall (getHitContact asks for sight of
//    where it is NOW);
//  - never against another player.
// The worst case is therefore a blow at an enemy that is kMostShift out of reach and stood in reach within the last
// kLineMost + kPictureMost seconds.
//
// AN ARROW (finding 1926, OT3-3110) is the same picture, struck later. On the player's screen it meets the enemy's picture
// after its flight; here it met the enemy itself, which is that much further on: at 500 ms it passed 188 u behind somebody
// who ran across. So the simulator lets the arrow fly the first part of its way at once, past where everybody stood in
// the player's picture (flyThroughPicture), and from there on as ever: it is then as far ahead as the picture is old.
// It flies no further and no faster than before, walls and water on its way stop it, and the same bounds hold. Sight of
// where the enemy is now is not asked for, as it is for a blow: who has stepped behind a wall since is still struck.
//
// Pure: compiled with the host c++ by server/test/lagrewind1919.test.ts and arrowpicture1926.test.ts.

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <vector>

namespace MWMP
{
    namespace LagRewind
    {
        constexpr float kLineLeast = 0.1f; // s, there and back: a line this good needs nothing
        constexpr float kLineMost = 0.6f; // s: the slowest line forgiven, whatever the server says
        constexpr float kPictureMost = 0.2f; // s: the picture is older than the line by its buffer (interp.lua: 0.09 to 0.3).
        // More of it would let a blow land that is out of reach on the screen too; what a full buffer lacks is in the reach.
        // The picture's usual age beyond the line: an arrow needs the one moment, not a span. From the table of finding 1926.
        constexpr float kPicture = 0.12f; // s
        constexpr float kShotStep = 1.f / 60.f; // s
        constexpr float kMostShift = 256.f; // u
        constexpr double kEvery = 0.035; // s between two remembered places
        constexpr float kLeap = 512.f; // u between two of them: a door or a teleport, not a way walked
        constexpr std::size_t kKept = 32; // 1.1 s and more
    }

    /** What is forgiven of a line of `line` seconds. */
    inline float forgivenLine(float line)
    {
        if (!std::isfinite(line) || line < LagRewind::kLineLeast)
            return 0.f;
        return std::min(line, LagRewind::kLineMost);
    }

    struct Spot
    {
        double t = 0;
        float x = 0, y = 0, z = 0;
    };

    /** Where one body stood lately. */
    class Trail
    {
        std::array<Spot, LagRewind::kKept> mRing;
        std::size_t mNext = 0;
        std::size_t mCount = 0;

        // 0: the newest.
        const Spot& back(std::size_t i) const
        {
            return mRing[(mNext + LagRewind::kKept - 1 - i) % LagRewind::kKept];
        }

        static float apart(const Spot& a, float x, float y, float z)
        {
            return std::sqrt((a.x - x) * (a.x - x) + (a.y - y) * (a.y - y) + (a.z - z) * (a.z - z));
        }

    public:
        void add(double now, float x, float y, float z)
        {
            if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z))
                return;
            if (mCount > 0)
            {
                if (apart(back(0), x, y, z) > LagRewind::kLeap)
                    mCount = 0;
                else if (now - back(0).t < LagRewind::kEvery)
                    return;
            }
            mRing[mNext] = { now, x, y, z };
            mNext = (mNext + 1) % LagRewind::kKept;
            mCount = std::min(mCount + 1, LagRewind::kKept);
        }

        double newest() const { return mCount > 0 ? back(0).t : 0; }

        /** Where it stood at `t`, between the two places around it. False: not known that far back. */
        bool at(double t, Spot& out) const
        {
            for (std::size_t i = 0; i < mCount; ++i)
            {
                const Spot& a = back(i);
                if (a.t > t)
                    continue;
                out = a;
                if (i > 0)
                {
                    const Spot& b = back(i - 1);
                    const float part = static_cast<float>((t - a.t) / (b.t - a.t));
                    out.x += (b.x - a.x) * part;
                    out.y += (b.y - a.y) * part;
                    out.z += (b.z - a.z) * part;
                }
                out.t = t;
                return true;
            }
            return false;
        }

        /** Did it stand, within the last `span` seconds, at a place `there(x, y, z)` says yes to? From now backwards,
         *  no place further than kMostShift from where it is now (x, y, z). */
        template <class There>
        bool lately(double now, float span, float x, float y, float z, There&& there) const
        {
            for (std::size_t i = 0; i < mCount; ++i)
            {
                const Spot& s = back(i);
                if (now - s.t > span)
                    return false;
                if (apart(s, x, y, z) <= LagRewind::kMostShift && there(s.x, s.y, s.z))
                    return true;
            }
            return false;
        }
    };

    struct Shot
    {
        float x, y, z, vx, vy, vz;
    };
    struct ShotBody
    {
        const Trail* trail; // nullptr: it has stood where it is
        Spot now; // its feet
        float radius, height;
    };

    /** Where it stood at `t` in the picture. Further than kMostShift from where it is now it is held at that distance, on
     *  the way there: left out, somebody very fast would be missed by a shot that hits them without all this. */
    inline Spot shownAt(const ShotBody& body, double t)
    {
        Spot out;
        if (body.trail == nullptr || !body.trail->at(t, out))
            return body.now;
        const float x = out.x - body.now.x, y = out.y - body.now.y, z = out.z - body.now.z;
        const float off = std::sqrt(x * x + y * y + z * z);
        if (off <= LagRewind::kMostShift)
            return out;
        const float part = LagRewind::kMostShift / off;
        return { t, body.now.x + x * part, body.now.y + y * part, body.now.z + z * part };
    }

    /** At which part (0 to 1) of its way from `a` to `b` a shot is inside a body that goes from `p` to `q`; 2: never. */
    inline float meetsBody(const Shot& a, const Shot& b, const Spot& p, const Spot& q, float radius, float height)
    {
        constexpr int kParts = 16; // 3 u of a fast arrow's step
        for (int i = 0; i <= kParts; ++i)
        {
            const float f = static_cast<float>(i) / kParts;
            const float x = a.x + (b.x - a.x) * f - (p.x + (q.x - p.x) * f);
            const float y = a.y + (b.y - a.y) * f - (p.y + (q.y - p.y) * f);
            const float z = a.z + (b.z - a.z) * f - (p.z + (q.z - p.z) * f);
            if (x * x + y * y <= radius * radius && z >= 0.f && z <= height)
                return f;
        }
        return 2.f;
    }

    /** Fly `shot` through the time its player's picture is old. Returns the index of the body it struck, `shot` being where;
     *  or -1: `shot` is where it flies on from. `wall(a, b)`: at which part of that way something else stops it; 2: nothing.
     *  It is then left in front of it, and strikes it by the ordinary way. */
    template <class Wall>
    int flyThroughPicture(
        Shot& shot, double now, float line, float gravity, const std::vector<ShotBody>& bodies, Wall&& wall)
    {
        line = forgivenLine(line);
        if (line <= 0.f)
            return -1;
        const float old = line + LagRewind::kPicture;
        const int steps = static_cast<int>(old / LagRewind::kShotStep);
        for (int i = 0; i < steps; ++i)
        {
            constexpr float dt = LagRewind::kShotStep;
            const double t = now - old + i * static_cast<double>(dt);
            Shot next = shot;
            next.vz -= gravity * dt;
            next.x += next.vx * dt;
            next.y += next.vy * dt;
            next.z += next.vz * dt;
            const float stop = wall(shot, next);
            float first = stop;
            int struck = -1;
            for (std::size_t b = 0; b < bodies.size(); ++b)
            {
                const float at = meetsBody(shot, next, shownAt(bodies[b], t), shownAt(bodies[b], t + dt), bodies[b].radius,
                    bodies[b].height);
                if (at <= 1.f && at < first)
                {
                    first = at;
                    struck = static_cast<int>(b);
                }
            }
            if (struck >= 0)
            {
                shot = { shot.x + (next.x - shot.x) * first, shot.y + (next.y - shot.y) * first,
                    shot.z + (next.z - shot.z) * first, next.vx, next.vy, next.vz };
                return struck;
            }
            if (stop <= 1.f)
                return -1;
            shot = next;
        }
        return -1;
    }
}

#endif
