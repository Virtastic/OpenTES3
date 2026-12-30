// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, part shadow: the lamps' maps on the card (gen_lampshadow.hpp says what is in them). One object, made
// only with the switch on; without it nothing of this exists. Main thread.
//
//   apply()   with the world's changes
//   draw()    between two frames (never while Scene::inFrame()), after them: draws the maps that are stale and submits them, so that every vertex they name is there
//   pick()    in the cull, when the lights of the frame are known, before they are sent
//   write()   before the bundles run
// The maps are drawn by the same code as the sun's (gen_depth_gpu.hpp), into a pass of their own.
#pragma once

#include "gen_depth_gpu.hpp"
#include "gen_lampshadow.hpp"

#include <memory>
#include <utility>

namespace omw::gen
{
    class LampShadows
    {
    public:
        LampShadows(OmwWgpu::GenAccess& scene, std::uint32_t lamps);
        ~LampShadows();
        LampShadows(const LampShadows&) = delete;
        LampShadows& operator=(const LampShadows&) = delete;

        // Bind group 3 and its layout. The card is asked whether it has the memory, so this takes a few frames; if it has not, the group is
        // there all the same and no lamp gets a shadow. Null: not yet.
        WGPUBindGroup group();
        WGPUBindGroupLayout layout(); // at once

        void apply(const WorldChanges& changes, const MaterialTable& table)
        {
            mCasters.apply(changes, [&](const MaterialHandle& h) {
                const MaterialDesc* d = table.get(h);
                return d && surfaceOf(d->state) == Surface::Solid && d->block.alphaRef == 0;
            });
            mCasters.mark(mPicker.lamps()); // here and not in draw(): what moved must not pile up while nothing is drawn
        }
        // `groupAt(slot) -> const Group*`
        template <class GroupAt>
        void draw(const MaterialTable& table, const ViewTest& test, GroupAt&& groupAt)
        {
            if (!usable())
                return;
            const bool look = mTiming == 0; // whether a shape that was missing has come
            mTiming = look ? kRetry : mTiming - 1;
            mViews.newFrame();
            mDrawing.clear();
            std::uint32_t never = 0;
            for (std::uint32_t i = 0; i < mPicker.lamps().size(); ++i)
            {
                const ShadowLamp& s = mPicker.lamps()[i];
                if (s.free() || !(s.stale || (mMissing[i] && look)))
                    continue;
                mCasters.round(s, mSlots);
                mParts.clear();
                std::uint32_t waiting = 0;
                for (const std::uint32_t slot : mSlots)
                    if (const Group* g = groupAt(slot))
                        for (const std::uint32_t p : mCasters.at(slot).parts)
                        {
                            const MaterialDesc* d = p < g->parts.size() ? table.get(g->parts[p].material) : nullptr;
                            const Readiness r = d ? mDepth.pipeline(*d, g->parts[p].mesh) : Readiness::Never;
                            if (r == Readiness::Ready)
                                mParts.push_back({ slot, p });
                            waiting += r == Readiness::Waiting;
                            never += r == Readiness::Never;
                        }
                if (!s.stale && waiting >= mMissing[i])
                    continue; // none has: the map stays as it is
                double clip[16];
                lampWorldToClip(s.position, s.reach, clip);
                mViews.add(clip, mParts, test);
                mDrawing.push_back({ i, waiting });
            }
            if (mDrawing.empty())
                return;
            mDepth.write(mViews);
            for (std::uint32_t v = 0; v < mDrawing.size(); ++v)
            {
                const auto [lamp, waiting] = mDrawing[v];
                DepthGpu::Counts counts;
                WGPURenderPassEncoder pass = begin(lamp);
                mDepth.run(pass, mViews, v, groupAt, counts);
                end(pass);
                ShadowLamp& s = mPicker.lamps()[lamp];
                s.drawn = true;
                s.stale = false;
                mMissing[lamp] = waiting + counts.missing; // looked at again: a shape comes to the card when the old path first draws it
                ++mCounts.maps;
                mCounts.draws += counts.draws;
            }
            submit();
            mCounts.never = never;
            mCounts.waiting = 0;
            for (std::uint32_t i = 0; i < mPicker.lamps().size(); ++i)
                mCounts.waiting += mPicker.lamps()[i].free() ? 0 : mMissing[i];
        }

        // `indoors`: only there. Afterwards each light of the frame has slotOf(its id).
        void pick(const std::vector<LightNow>& now, const double (&worldToView)[16], double seconds, bool indoors);
        std::int32_t slotOf(std::int32_t light) const
        {
            const std::int32_t i = mPicker.find(light);
            return i >= 0 && mPicker.lamps()[i].drawn ? i : -1;
        }
        void write(const double (&worldToView)[16]);

        void deviceLost(); // nothing is released, all of it is made again on demand

        struct Counts // since the start: a room where nothing moves adds none
        {
            std::uint64_t maps = 0, draws = 0;
            std::uint32_t waiting = 0, never = 0; // of the shapes round the lamps drawn last: not on the card yet; left out for good
        };
        const Counts& counts() const { return mCounts; }

    private:
        static constexpr std::uint32_t kRetry = 15; // frames
        struct Memory // what the card said; its callback may come after this object has gone
        {
            int asked = 0;
            bool refused = false;
        };
        bool usable() { return group() && !mSmall; }
        void makeMaps();
        void dropMaps();
        WGPURenderPassEncoder begin(std::uint32_t lamp);
        void end(WGPURenderPassEncoder pass);
        void submit();

        const std::uint32_t mCount;
        DepthGpu mDepth;
        DepthViews mViews;
        LampPicker mPicker;
        LampCasters mCasters;

        WGPUBindGroupLayout mLayout = nullptr;
        WGPUTexture mTexture = nullptr;
        WGPUTextureView mLayers[kMaxShadowLamps] = {}, mAll = nullptr;
        WGPUSampler mCompare = nullptr;
        WGPUBuffer mBlock = nullptr;
        WGPUBindGroup mGroup = nullptr;
        WGPUCommandEncoder mEncoder = nullptr;
        std::shared_ptr<Memory> mMemory;
        bool mSmall = false; // the card had no room: one texel a lamp, never drawn

        std::uint32_t mMissing[kMaxShadowLamps] = {}, mTiming = 0;
        Counts mCounts;
        // scratch
        std::vector<std::uint32_t> mSlots;
        std::vector<PartInView> mParts;
        std::vector<std::pair<std::uint32_t, std::uint32_t>> mDrawing; // lamp, shapes that wait
    };
}
