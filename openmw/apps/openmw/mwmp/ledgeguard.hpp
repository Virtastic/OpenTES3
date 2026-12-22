// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_LEDGEGUARD_H
#define OPENMW_MWMP_LEDGEGUARD_H

// OT3-1611 (finding 144): A WALKER NEVER TAKES A STRAIGHT LEG OFF A CLIFF.
//
// AiPackage::pathTo plans over the navmesh, and when that plan stops short of the target (a
// partial path: the target stands somewhere the walker's navmesh does not reach, such as beside
// the Heart of Lorkhan) or cannot be made at all (the "straight" fallback: no navmesh yet for this
// agent's size in a freshly loaded cell), the engine adds the target itself as a last, straight
// leg "to try to get to where you want to go". On flat ground that is harmless. Over Akulakhan's
// chasm it walked the sim peer's Dagoth Ur (dagoth_ur_2) off the walkway into the lava 3,000 u
// below, chasing a player at the Heart: he died of the fall, and the final fight was never played
// (s963 on 2cdbf4ea and f694ab05). With one player at a desktop the player stands on the walkway
// and the plan reaches him; with a party, snaps and an avatar the peer only follows, the target
// is off the mesh far more often, so it is the multiplayer world that walked him off.
//
// The guard walks the straight leg in steps, sampling the ground under each one, and cuts the leg
// at the last step before a drop deeper than `maxDrop` (or no ground at all within the probe). The
// walker stops at the edge and keeps facing its target, as a vanilla pathgrid walker would. Only
// walkers: a flyer, a swimmer or a levitating actor is never cut (the caller skips them).
//
// Header only and engine free: `ground(x, y, zTop, depth)` is the caller's downward ray (the
// physics world in the engine, a table in mwmp/test/ledgeguard_test.cpp); it returns the ground's
// z under (x, y) within `depth` below zTop, or NaN when the ray hits nothing.

#include <cmath>

namespace MWMP::LedgeGuard
{
    struct Point
    {
        float x = 0.f, y = 0.f, z = 0.f;
    };

    struct Tunables
    {
        float step = 64.f; // horizontal distance between ground samples
        float maxDrop = 300.f; // a deeper drop between two samples is a cliff
        // The ray starts this far above the last ground: the walker's own height band, above any
        // step or slope it can climb in one sample, and below its head. Finding 145's leftover: at
        // 200 u, a multi-storey interior's upper floor less than 200 u overhead read as the ground
        // (a "step up"), and the next sample past its edge saw a false drop from it and cut the leg.
        // A ceiling lower than this is one the walker could not pass under anyway.
        float probeUp = 96.f;
        float deepProbe = 8192.f; // how deep the one extra ray at a cut looks for the drop (log only)
        int maxSamples = 64; // a longer leg is sampled more coarsely (bounded rays per plan)
    };

    /** How far along from -> to (0..1) a walker can go before the first cliff; 1 when the whole leg
     *  is safe. 0 means the very first step is over the edge: do not walk at all. When there is no
     *  ground under `from` itself (the walker is already falling, or the physics has no floor
     *  there), the leg is left alone (1): the guard only ever stops a walk that starts on ground. */
    template <class Ground>
    float safeFraction(
        const Point& from, const Point& to, Ground&& ground, const Tunables& t = {}, float* dropOut = nullptr)
    {
        const float dx = to.x - from.x, dy = to.y - from.y;
        const float len = std::sqrt(dx * dx + dy * dy);
        if (!(len > t.step) || !(t.step > 0.f))
            return 1.f;
        float last = ground(from.x, from.y, from.z + t.probeUp, t.probeUp + t.maxDrop);
        if (std::isnan(last))
            return 1.f;
        int n = static_cast<int>(std::ceil(len / t.step));
        if (t.maxSamples > 0 && n > t.maxSamples)
            n = t.maxSamples;
        for (int i = 1; i <= n; ++i)
        {
            const float f = i == n ? 1.f : static_cast<float>(i) / static_cast<float>(n);
            const float x = from.x + dx * f, y = from.y + dy * f;
            // Start at the walker's own height over the last ground, raised by the leg's climb in
            // this sample (at most a 45 degree slope over the sample's length), so a slope up toward
            // a target on a higher floor is still found but a floor overhead is never cast from.
            const float lineZ = from.z + (to.z - from.z) * f;
            const float stepLen = len / static_cast<float>(n);
            const float scale = std::fmax(1.f, stepLen / t.step);
            const float climb = std::fmin(std::fmax(lineZ - last, 0.f), stepLen);
            const float top = last + t.probeUp * scale + climb;
            const float g = ground(x, y, top, (top - last) + t.maxDrop);
            if (std::isnan(g) || last - g > t.maxDrop)
            {
                // The cliff's depth below the last ground, for the stand line (observability only): the
                // sampling ray stops at maxDrop, so one deeper ray at the cut, only when asked; -1
                // when there is no ground even `deepProbe` below (the void, an unloaded cell).
                if (dropOut)
                {
                    const float deep = ground(x, y, top, (top - last) + t.deepProbe);
                    *dropOut = std::isnan(deep) ? -1.f : last - deep;
                }
                return static_cast<float>(i - 1) / static_cast<float>(n);
            }
            last = g;
        }
        return 1.f;
    }

    /** The leg cut at the first cliff: `to` itself when safe, else the last safe sample (at its
     *  ground height). `cut` says whether it was cut; `none` that not even one step is safe. */
    template <class Ground>
    Point clampLeg(const Point& from, const Point& to, Ground&& ground, bool& cut, bool& none, const Tunables& t = {},
        float* dropOut = nullptr)
    {
        const float f = safeFraction(from, to, ground, t, dropOut);
        cut = f < 1.f;
        none = !(f > 0.f);
        if (!cut)
            return to;
        Point p{ from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f, from.z + (to.z - from.z) * f };
        const float g = ground(p.x, p.y, std::fmax(from.z, p.z) + t.probeUp, 2.f * t.probeUp + t.maxDrop);
        if (!std::isnan(g))
            p.z = g;
        return p;
    }

    /** OT3-1611 observability. The guard has no give-up: a walker whose last leg is cut the same way
     *  on every replan stands at the edge for as long as its target stays out of reach (vanilla
     *  would have walked it off). That is the intended outcome at Akulakhan, but a live occurrence
     *  on an ordinary road would strand a traveller or an escort, so the peer says so: once a walker
     *  has stood at a cut leg for `minSecs`, one line, then at most one per `every` seconds of
     *  standing. Feed it every frame the walker stands at the cut edge (`dt` seconds); moving more
     *  than `moveTol` from where it stood, or `clear()` (it arrived, or walks again), restarts the
     *  stand. The rate limit survives a restart, so a walker shuffling at the edge still says at most
     *  one line per `every` seconds. Behaviour is never changed by it. */
    struct StandWatch
    {
        float minSecs = 20.f;
        float every = 60.f;
        float moveTol = 32.f;

        bool standing = false;
        Point at;
        float stood = 0.f; // seconds at this spot
        float sinceSaid = 0.f; // seconds of standing since the last line
        bool said = false; // a line was ever said

        /** True when a line is due now. */
        bool update(const Point& pos, float dt)
        {
            if (!(dt > 0.f))
                dt = 0.f;
            sinceSaid += dt;
            const float dx = pos.x - at.x, dy = pos.y - at.y, dz = pos.z - at.z;
            if (!standing || dx * dx + dy * dy + dz * dz > moveTol * moveTol)
            {
                standing = true;
                at = pos;
                stood = 0.f;
                return false;
            }
            stood += dt;
            if (stood <= minSecs || (said && sinceSaid < every))
                return false;
            said = true;
            sinceSaid = 0.f;
            return true;
        }

        void clear() { standing = false; stood = 0.f; }
    };

    /** OT3-1611 give-up (hotfix 11, s1570). The guard alone has no give-up, so an AiTravel walker
     *  whose last leg is cut the same way on every replan stood at the edge for good, where vanilla
     *  would have walked (or stepped down) and arrived: s1570's traveller in Ebonheart stood 30 s
     *  1317 u short. A walker that has stood `giveUpSecs` at a cut edge goes back to the vanilla leg,
     *  unless the drop that cut it is one no walker should take: no ground at all (the void, an
     *  unloaded cell: drop < 0) or deeper than `maxYieldDrop` (Akulakhan's lava is 3000 u down:
     *  Dagoth Ur stays on the walkway). Feed it every frame the walker stands at the cut edge. */
    struct CutWait
    {
        float giveUpSecs = 10.f;
        float moveTol = 32.f;
        float maxYieldDrop = 1000.f;

        bool standing = false;
        Point at;
        float stood = 0.f;

        /** True once the walker has stood long enough AND the drop is one vanilla may take. */
        bool update(const Point& pos, float dt, float drop)
        {
            if (!(dt > 0.f))
                dt = 0.f;
            const float dx = pos.x - at.x, dy = pos.y - at.y, dz = pos.z - at.z;
            if (!standing || dx * dx + dy * dy + dz * dz > moveTol * moveTol)
            {
                standing = true;
                at = pos;
                stood = 0.f;
                return false;
            }
            stood += dt;
            return stood >= giveUpSecs && mayYield(drop);
        }

        bool mayYield(float drop) const { return drop >= 0.f && drop <= maxYieldDrop; }

        void clear() { standing = false; stood = 0.f; }
    };
}

#endif
