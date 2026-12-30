// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part world: the lights of a group (OT3-2592).
//
// Today's rule (LightListCallback::pushLightState): the lights whose sphere touches the node's sphere; more than fit
// are cut by LightCut::select with last frame's winners held; ordered by id. Today every node in view chooses again
// every frame. Here a group chooses again only when it or a light near it changed, which gives the same list: with the
// same lights and its own winners held, select() returns those winners (they beat the others before, and holding only
// helps them). The host test checks that too.
//
// Two differences from today, neither visible unless more than `maxLights` lights reach one group or a sphere just
// touches it: distances are taken in world space, not view space (other last bits), and a group out of view goes on
// choosing, where today it keeps the list it had when it was last seen.
#pragma once

#include "../../../openmw/components/sceneutil/lightcut.hpp"
#include "gen_types.hpp"

#include <algorithm>
#include <cmath>
#include <utility>
#include <vector>

namespace omw::gen
{
    // A sphere of the group's space in world space, by the rule of transformBoundingSphere (components/sceneutil/util.hpp).
    inline Sphere toWorld(const Group& g, const Sphere& s)
    {
        if (!(s.r >= 0))
            return s;
        const float* m = g.rotationScale;
        const double p[3] = { s.x, s.y, s.z };
        double c[3], longest = 0;
        for (int i = 0; i < 3; ++i)
        {
            c[i] = g.origin[i] + m[i] * p[0] + m[3 + i] * p[1] + m[6 + i] * p[2];
            const double x = m[3 * i], y = m[3 * i + 1], z = m[3 * i + 2];
            longest = std::max(longest, x * x + y * y + z * z);
        }
        return { static_cast<float>(c[0]), static_cast<float>(c[1]), static_cast<float>(c[2]),
            static_cast<float>(s.r * std::sqrt(longest)) };
    }

    // osg::BoundingSphere::intersects
    inline bool touches(const Sphere& s, float x, float y, float z, float r)
    {
        const float dx = s.x - x, dy = s.y - y, dz = s.z - z, sum = s.r + r;
        return s.r >= 0 && r >= 0 && dx * dx + dy * dy + dz * dz <= sum * sum;
    }

    class LightChooser
    {
    public:
        // Each frame, before choose(). The order of `lights` does not matter; ids are unique.
        void newFrame(const std::vector<LightReach>& lights, std::size_t maxLights = kMaxGroupLights)
        {
            maxLights = std::min<std::size_t>(maxLights, kMaxGroupLights);
            mAll = maxLights != mMax;
            mMax = maxLights;
            mBefore.swap(mNow);
            mNow.clear();
            for (const LightReach& l : lights)
                if (l.slot < kMaxLights) // no place in the frame's table: it cannot be drawn, so it takes nobody's place
                    mNow.push_back(l);
            std::sort(mNow.begin(), mNow.end(), [](const LightReach& a, const LightReach& b) { return a.id < b.id; });

            mChanged.clear();
            std::size_t a = 0, b = 0;
            while (a < mBefore.size() || b < mNow.size())
            {
                if (b == mNow.size() || (a < mBefore.size() && mBefore[a].id < mNow[b].id))
                    mChanged.push_back(mBefore[a++]); // went out
                else if (a == mBefore.size() || mNow[b].id < mBefore[a].id)
                    mChanged.push_back(mNow[b++]); // came in
                else
                {
                    const LightReach &o = mBefore[a++], &n = mNow[b++];
                    if (o.x != n.x || o.y != n.y || o.z != n.z || o.reach != n.reach || o.slot != n.slot)
                    {
                        mChanged.push_back(o);
                        mChanged.push_back(n);
                    }
                }
            }
        }

        // True: `out` is new and has to be written. `sphere`: of the whole node that carries today's light list, in
        // world space. For a chunk that is the chunk, not only its claimed shapes.
        bool choose(std::size_t slot, const Sphere& sphere, std::uint32_t ignored, GpuGroupLights& out)
        {
            if (slot >= mSlots.size())
                mSlots.resize(slot + 1);
            Memory& m = mSlots[slot];
            const bool same = m.valid && !std::exchange(m.again, false) && !mAll && m.ignored == ignored && m.sphere.x == sphere.x
                && m.sphere.y == sphere.y && m.sphere.z == sphere.z && m.sphere.r == sphere.r;
            if (same
                && std::none_of(mChanged.begin(), mChanged.end(),
                    [&](const LightReach& l) { return touches(sphere, l.x, l.y, l.z, l.reach); }))
                return false;

            mCandidates.clear();
            mPlaces.clear();
            for (const LightReach& l : mNow)
                if (static_cast<std::uint32_t>(l.id) != ignored && touches(sphere, l.x, l.y, l.z, l.reach))
                {
                    mCandidates.push_back({ l.x, l.y, l.z, l.reach, l.id });
                    mPlaces.push_back(l.slot);
                }
            SceneUtil::LightCut::select(
                { sphere.x, sphere.y, sphere.z, sphere.r }, mCandidates, mMax, m.held, mWinners);

            GpuGroupLights list{};
            m.held.clear();
            for (std::size_t i : mWinners)
            {
                m.held.push_back(mCandidates[i].id); // ascending
                list.packed[list.count / 2] |= mPlaces[i] << (list.count % 2 * 16);
                ++list.count;
            }
            const bool changed = !m.valid || list.count != m.list.count
                || !std::equal(std::begin(list.packed), std::end(list.packed), std::begin(m.list.packed));
            m.valid = true;
            m.ignored = ignored;
            m.sphere = sphere;
            m.list = list;
            out = list;
            return changed;
        }

        // The slot is left out in this frame, so it does not hear what changed: it chooses anew the next time it is asked. What was
        // written stays good.
        void again(std::size_t slot)
        {
            if (slot < mSlots.size())
                mSlots[slot].again = true;
        }

        // The slot has a new owner, or what was written is lost.
        void forget(std::size_t slot)
        {
            if (slot < mSlots.size())
                mSlots[slot] = {};
        }

    private:
        struct Memory
        {
            bool valid = false, again = false;
            std::uint32_t ignored = kNone;
            Sphere sphere;
            std::vector<int> held;
            GpuGroupLights list{};
        };
        std::vector<Memory> mSlots;
        std::vector<LightReach> mBefore, mNow, mChanged; // the first two by id
        std::size_t mMax = kMaxGroupLights;
        bool mAll = false;
        // kept between calls for their memory
        std::vector<SceneUtil::LightCut::Light> mCandidates;
        std::vector<std::uint32_t> mPlaces;
        std::vector<std::size_t> mWinners;
    };
}
