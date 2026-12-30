// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1: what the new path writes each frame, worked out on the CPU (docs/webgpu-engine/PLAN.md):
// the matrices of the groups in view, both frame blocks, the lights in reach and the groups' lists. Pure: no OSG, no webgpu.h, C++17. Host test:
// test/gen_frame_test.cpp.
//
// The numbers are to be today's, to the last bit where that costs nothing: the same operations in the same order as OSG
// and the bridge (osg_wgpu_bridge.cpp StateInputs::builtin, lightmanager.cpp getLightListStateSet).
#pragma once

#include "gen_types.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <string_view>
#include <unordered_map>
#include <utility>

namespace omw::gen
{
    // ---- matrices --------------------------------------------------------------------------------------------------------
    // OSG's matrices take rows on the left, element (row, column) at [row * 4 + column]. `out` is what today's uniforms hold.
    inline void groupMatrices(
        const double (&worldToView)[16], const double (&origin)[3], const float (&axes)[9], GpuGroupMatrices& out)
    {
        double m[16];
        std::copy(std::begin(worldToView), std::end(worldToView), m);
        // osg::Matrixd::preMultTranslate(Vec3f)
        for (int i = 0; i < 3; ++i)
        {
            const float by = static_cast<float>(origin[i]);
            if (by == 0)
                continue;
            for (int c = 0; c < 4; ++c)
                m[12 + c] += by * m[i * 4 + c];
        }
        constexpr float unit[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        if (!std::equal(std::begin(axes), std::end(axes), unit))
        {
            double rows[12];
            std::copy(m, m + 12, rows);
            for (int i = 0; i < 3; ++i)
                for (int c = 0; c < 4; ++c)
                    m[i * 4 + c]
                        = axes[i * 3] * rows[c] + axes[i * 3 + 1] * rows[4 + c] + axes[i * 3 + 2] * rows[8 + c];
        }
        for (int i = 0; i < 16; ++i)
            out.modelView[i] = static_cast<float>(m[i]);

        // osg::Matrixd::invert_4x3, its 3x3 part; the normal matrix is its transpose.
        double r00 = m[0], r10 = m[4], r20 = m[8];
        const double r01 = m[1], r02 = m[2], r11 = m[5], r12 = m[6], r21 = m[9], r22 = m[10];
        double inv[3][3];
        inv[0][0] = r11 * r22 - r12 * r21;
        inv[0][1] = r02 * r21 - r01 * r22;
        inv[0][2] = r01 * r12 - r02 * r11;
        const double over = 1.0 / (r00 * inv[0][0] + r10 * inv[0][1] + r20 * inv[0][2]);
        r00 *= over;
        r10 *= over;
        r20 *= over;
        for (double& v : inv[0])
            v *= over;
        inv[1][0] = r12 * r20 - r10 * r22;
        inv[1][1] = r00 * r22 - r02 * r20;
        inv[1][2] = r02 * r10 - r00 * r12;
        inv[2][0] = r10 * r21 - r11 * r20;
        inv[2][1] = r01 * r20 - r00 * r21;
        inv[2][2] = r00 * r11 - r01 * r10;
        for (int i = 0; i < 3; ++i)
        {
            for (int j = 0; j < 3; ++j)
                out.normal[i * 4 + j] = static_cast<float>(inv[j][i]);
            out.normal[i * 4 + 3] = 0;
        }
    }

    // ---- the two frame blocks -----------------------------------------------------------------------------------------------
    struct FrameMember
    {
        std::string_view name; // the uniform's
        std::uint32_t offset, count; // in floats
    };
    // wgsl-prep.mjs FRAME_BLOCK, in its order: 128 floats without a hole.
    constexpr FrameMember kFrameMembers[] = {
        { "projectionMatrix", 0, 16 },
        { "osg_ViewMatrix", 16, 16 },
        { "osg_ViewMatrixInverse", 32, 16 },
        { "shadowSpaceMatrix0", 48, 16 },
        { "shadowSpaceMatrix1", 64, 16 },
        { "sun_position", 80, 4 },
        { "sun_diffuse", 84, 4 },
        { "sun_ambient", 88, 4 },
        { "sun_specular", 92, 4 },
        { "osg_Fog_color", 96, 4 },
        { "clipPlane", 100, 4 },
        { "gridSize", 104, 3 },
        { "clusterFar", 107, 1 },
        { "playerPos", 108, 3 },
        { "near", 111, 1 },
        { "screenRes", 112, 2 },
        { "far", 114, 1 },
        { "skyBlendingStart", 115, 1 },
        { "osg_Fog_start", 116, 1 },
        { "osg_Fog_end", 117, 1 },
        { "osg_Fog_scale", 118, 1 },
        { "osg_Fog_density", 119, 1 },
        { "maximumShadowMapDistance", 120, 1 },
        { "shadowFadeStart", 121, 1 },
        { "osg_SimulationTime", 122, 1 },
        { "windSpeed", 123, 1 },
        { "rainIntensity", 124, 1 },
        { "shadowPcfTaps", 125, 1 },
        { "shadowMapTexel", 126, 1 },
        { "shadowLampBias", 127, 1 },
    };
    // GpuFrameBlock2 (gen-wgsl.mjs FRAME2).
    constexpr FrameMember kFrame2Members[] = {
        { "aerialHaze", offsetof(GpuFrameBlock2, aerialHaze) / 4, 4 },
        { "pbrState", offsetof(GpuFrameBlock2, pbrState) / 4, 4 },
        { "pbrEnvSky", offsetof(GpuFrameBlock2, pbrEnvSky) / 4, 3 },
        { "viewmodelShade", offsetof(GpuFrameBlock2, viewmodelShade) / 4, 1 },
        { "pbrEnvHorizon", offsetof(GpuFrameBlock2, pbrEnvHorizon) / 4, 3 },
        { "pbrEnvGround", offsetof(GpuFrameBlock2, pbrEnvGround) / 4, 3 },
        { "viewmodelDepth", offsetof(GpuFrameBlock2, viewmodelDepth) / 4, 2 },
        { "webDayCap", offsetof(GpuFrameBlock2, webDayCap) / 4, 1 },
        { "sunDirectness", offsetof(GpuFrameBlock2, sunDirectness) / 4, 1 },
    };
    constexpr std::size_t kFrameFloats = 128;

    // `ask(name, values, count) -> bool` answers with today's value; what it has no answer for is 0, as in WebGL.
    template <std::size_t N, class Ask>
    void fillFrame(const FrameMember (&members)[N], float* block, std::size_t floats, Ask&& ask)
    {
        std::fill(block, block + floats, 0.f);
        for (const FrameMember& m : members)
        {
            const float* values = nullptr;
            std::size_t count = 0;
            if (ask(m.name, values, count) && values)
                std::copy(values, values + std::min<std::size_t>(count, m.count), block + m.offset);
        }
    }

    // ---- lights -------------------------------------------------------------------------------------------------------------
    // One light that today's distance fade has not put out, as the LightSource holds it this frame.
    struct LightNow
    {
        float position[3] = {}; // world
        float ambient[3] = {}, diffuse[3] = {}, specular[3] = {};
        float constant = 0, linear = 0, quadratic = 0;
        float radius = 0; // times the light radius multiplier
        std::int32_t id = 0;
        std::uint32_t flags = 0; // LightFlag
    };

    // A light keeps its place in the array while it is in reach, so that the groups' lists stay as they are.
    class FrameLights
    {
    public:
        void set(const double (&worldToView)[16], const std::vector<LightNow>& now)
        {
            mReach.clear();
            mKept.clear();
            mDropped = 0;
            const std::vector<LightNow>* from = &now;
            if (now.size() > kMaxLights) // those whose reach begins nearest to the eye
            {
                mNearest = now;
                const auto gap = [&](const LightNow& l) {
                    float p[3];
                    toView(worldToView, l.position, p);
                    return std::sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) - l.radius;
                };
                std::sort(mNearest.begin(), mNearest.end(), [&](const LightNow& a, const LightNow& b) {
                    const float ga = gap(a), gb = gap(b);
                    return ga != gb ? ga < gb : a.id < b.id;
                });
                mDropped = mNearest.size() - kMaxLights;
                mNearest.resize(kMaxLights);
                from = &mNearest;
            }
            for (const LightNow& l : *from)
                if (const auto it = mSlots.find(l.id); it != mSlots.end())
                    mKept.emplace(l.id, it->second);
            mTaken.assign(kMaxLights, false);
            for (const auto& [id, slot] : mKept)
                mTaken[slot] = true;
            std::uint32_t free = 0, end = 0;
            for (const LightNow& l : *from)
            {
                auto it = mKept.find(l.id);
                if (it == mKept.end())
                {
                    while (mTaken[free])
                        ++free;
                    mTaken[free] = true;
                    it = mKept.emplace(l.id, free).first;
                }
                const std::uint32_t slot = it->second;
                end = std::max(end, slot + 1);
                if (mGpu.size() < end)
                    mGpu.resize(end);
                write(worldToView, l, mGpu[slot]);
                mReach.push_back({ l.position[0], l.position[1], l.position[2], l.radius, l.id, slot });
            }
            for (std::uint32_t i = 0; i < end; ++i)
                if (!mTaken[i])
                    mGpu[i] = GpuLight{};
            mGpu.resize(end);
            mSlots.swap(mKept);
        }

        // Part shadow: each light's map, `slotOf(LightSource::getId())`, -1 for none. After set(), before the lights are sent.
        template <class SlotOf>
        void shadowSlots(SlotOf&& slotOf)
        {
            for (const LightReach& r : mReach)
                mGpu[r.slot].shadowSlot = slotOf(r.id);
        }

        const std::vector<LightReach>& reach() const { return mReach; } // for World::lights()
        const std::vector<GpuLight>& gpu() const { return mGpu; } // by slot, up to the last one in use
        std::size_t dropped() const { return mDropped; } // more than fit: a line in the log

    private:
        // osg::Vec4f(position, 1) * osg::Matrixd
        static void toView(const double (&m)[16], const float (&p)[3], float (&out)[3])
        {
            for (int c = 0; c < 3; ++c)
                out[c] = static_cast<float>(m[c] * p[0] + m[4 + c] * p[1] + m[8 + c] * p[2] + m[12 + c]);
        }
        static void write(const double (&view)[16], const LightNow& l, GpuLight& g)
        {
            g = GpuLight{};
            toView(view, l.position, g.position);
            std::copy(std::begin(l.ambient), std::end(l.ambient), g.ambient);
            std::copy(std::begin(l.diffuse), std::end(l.diffuse), g.diffuse);
            std::copy(std::begin(l.specular), std::end(l.specular), g.specular);
            g.constant = l.constant;
            g.linear = l.linear;
            g.quadratic = l.quadratic;
            g.radius = l.radius;
            g.id = static_cast<std::uint32_t>(l.id);
            g.flags = l.flags;
            g.shadowSlot = -1;
            g.steady = 1;
        }

        std::vector<LightReach> mReach;
        std::vector<GpuLight> mGpu;
        std::vector<LightNow> mNearest;
        std::vector<bool> mTaken;
        std::unordered_map<std::int32_t, std::uint32_t> mSlots, mKept;
        std::size_t mDropped = 0;
    };

    // ---- the groups' numbers, by slot ------------------------------------------------------------------------------------------
    // What lies in the two storage buffers, kept here too: a buffer that has to grow is filled again from it.
    class GroupStore
    {
    public:
        struct Range // of slots; empty: nothing to send
        {
            std::uint32_t from = kNone, to = 0;
            bool empty() const { return from >= to; }
            void add(std::uint32_t slot)
            {
                from = std::min(from, slot);
                to = std::max(to, slot + 1);
            }
        };

        void apply(const WorldChanges& c)
        {
            if (c.everythingLeft)
                for (Place& p : mPlaces)
                    p.in = false;
            for (const GroupHandle& h : c.left)
                if (h.slot < mPlaces.size())
                    mPlaces[h.slot].in = false;
            for (const WorldChanges::Enter& e : c.entered)
            {
                if (e.handle.slot >= mPlaces.size())
                {
                    mPlaces.resize(e.handle.slot + 1);
                    mMatrices.resize(mPlaces.size());
                    mLists.resize(mPlaces.size());
                }
                put(e.handle.slot, e.group.origin, e.group.rotationScale);
                mPlaces[e.handle.slot].in = true;
                // The one before it in this slot had lights; a group without a list has none.
                mLists[e.handle.slot] = GpuGroupLights{};
                mListsToSend.add(e.handle.slot);
            }
            for (const Move& m : c.moved)
                if (m.group.slot < mPlaces.size())
                    put(m.group.slot, m.origin, m.rotationScale);
        }
        // World::lights()' answer (GroupLightsWrite).
        template <class Writes>
        void lists(const Writes& writes)
        {
            for (const auto& w : writes)
                if (w.slot < mLists.size())
                {
                    mLists[w.slot] = w.list;
                    mListsToSend.add(w.slot);
                }
        }
        // Of the groups in view alone. Returns the slots between which something was written.
        Range matrices(const double (&worldToView)[16], const std::vector<std::uint32_t>& slots)
        {
            Range r;
            for (std::uint32_t slot : slots)
            {
                if (slot >= mPlaces.size() || !mPlaces[slot].in)
                    continue;
                groupMatrices(worldToView, mPlaces[slot].origin, mPlaces[slot].axes, mMatrices[slot]);
                r.add(slot);
            }
            return r;
        }
        Range takeLists() { return std::exchange(mListsToSend, Range{}); }

        std::uint32_t size() const { return static_cast<std::uint32_t>(mPlaces.size()); }
        const GpuGroupMatrices* matrixData() const { return mMatrices.data(); }
        const GpuGroupLights* listData() const { return mLists.data(); }

    private:
        struct Place
        {
            double origin[3] = {};
            float axes[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
            bool in = false;
        };
        void put(std::uint32_t slot, const double (&origin)[3], const float (&axes)[9])
        {
            std::copy(std::begin(origin), std::end(origin), mPlaces[slot].origin);
            std::copy(std::begin(axes), std::end(axes), mPlaces[slot].axes);
        }
        std::vector<Place> mPlaces;
        std::vector<GpuGroupMatrices> mMatrices;
        std::vector<GpuGroupLights> mLists;
        Range mListsToSend;
    };
}
