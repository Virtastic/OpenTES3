// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2 (docs/webgpu-engine/SHADOW.md): ?wgen=1&wgenshadow=1. The claimed groups cast into the sun's shadow maps from
// the new path. The maps, their matrices and their place in the frame stay MWShadowTechnique's; the old path draws people, ground, leaves
// and whatever is not claimed into the same maps, behind our draws in the same pass.
//
// Old or new is decided once a map, for all claimed groups together, before its cameras are walked: the walk leaves them out by one bit of
// the mask. So one claimed group that cannot be drawn yet keeps all of them on the old path for that frame, and nothing is missing or
// drawn twice. One that never can (Readiness::Never) goes back to the old path whole, picture included.
//
// Only the main view's maps. The water's cameras and the map's are walked as before. On low nothing solid casts, and nothing happens here.
// Main thread. Called by gen_glue.cpp alone.
#pragma once

#include "../gen/gen_cull.hpp"
#include "../gen/gen_depth_gpu.hpp"
#include "../gen/world.hpp"

#include <osg/Camera>
#include <osg/Polytope>

#include <emscripten/emscripten.h>

#include <algorithm>
#include <cstdio>
#include <utility>
#include <vector>

namespace omw::gen
{
    class SunMaps
    {
    public:
        // `surfaces`: the picture's materials, for leaves and fences
        SunMaps(OmwWgpu::GenAccess& scene, SurfaceGroups surfaces)
            : mScene(scene)
            , mGpu(scene, std::move(surfaces))
        {
        }

        // ---- what came, went or lies elsewhere now ----------------------------------------------------------------------------------
        void apply(const WorldChanges& changes)
        {
            if (changes.everythingLeft)
                mAnswers.everythingLeft();
            for (const GroupHandle& h : changes.left)
                mAnswers.left(h);
            for (const WorldChanges::Enter& e : changes.entered)
                mAnswers.enter(e.handle, e.group);
            mReady.apply(changes);
        }
        void meshGone(std::uint64_t id) { mAnswers.meshGone(id); }
        void again() { mAnswers.again(); }

        // ---- between two frames --------------------------------------------------------------------------------------------------------
        // `never`: groups that this switch sends back to the old path (a caster with holes in it).
        void ask(const MaterialTable& table, std::vector<Answer>& never)
        {
            mMaps.clear();
            mViews.newFrame();
            mWritten = false;
            counts = Counts();
            if (mGpu.shape(mSeen))
                mAnswers.again();
            mAnswers.refresh(table, mGpu, never);
            mReady.tell(never);
            never.erase(std::remove_if(never.begin(), never.end(), [](const Answer& a) { return a.state != Readiness::Never; }), never.end());
        }
        // After World::beginFrame() and apply(): the claims of the frame are fixed now.
        void claimed(const World& world)
        {
            mAll = mReady.all([&](std::uint32_t slot) { return world.claimed(slot); });
        }

        // ---- in the cull, for each map -------------------------------------------------------------------------------------------------
        // True: this map's claimed groups are ours, and its walk must leave them out.
        bool begins(float offsetFactor, float offsetUnits)
        {
            mSeen.offsetFactor = offsetFactor;
            mSeen.offsetUnits = offsetUnits;
            mWalking = mAll && mGpu.shape() == mSeen && mSeen.depth != OmwWgpu::TexFormat::Undefined;
            if (mWalking)
                ++counts.maps;
            else
                ++counts.old;
            return mWalking;
        }
        bool walking() const { return mWalking; }

        // `inLight`: planes in the space of the light's camera. `casts(slot)`: World::sunTakes and the kinds that cast here.
        template <class Casts>
        void walked(const osg::Camera& camera, const osg::Polytope& inLight, const ViewTest& test, Casts&& casts)
        {
            const double start = emscripten_get_now();
            mWalking = false;
            View v;
            v.kind = ViewKind::Shadow;
            v.wantedFlags = Group_CastsSun;
            std::copy(camera.getViewMatrix().ptr(), camera.getViewMatrix().ptr() + 16, v.worldToView);
            std::copy(camera.getProjectionMatrix().ptr(), camera.getProjectionMatrix().ptr() + 16, v.projection);
            for (double(&plane)[4] : v.planes)
                plane[3] = 1; // none
            osg::Polytope inWorld(inLight);
            inWorld.transformProvidingInverse(camera.getViewMatrix()); // the inverse of "light to world"
            mPlanes.clear();
            for (const osg::Plane& p : inWorld.getPlaneList())
                mPlanes.push_back({ p[0], p[1], p[2], p[3] });
            test.test(v, casts, mInView, &mParts, &mPlanes);
            double clip[16];
            depthWorldToClip(v.worldToView, v.projection, mGpu.shape(), clip);
            mMaps.push_back({ &camera, mViews.add(clip, mParts, test) });
            counts.groups += static_cast<std::uint32_t>(mInView.slots.size());
            counts.ms += emscripten_get_now() - start;
        }

        // ---- when the map is drawn --------------------------------------------------------------------------------------------------------
        bool wants(const osg::Camera& camera) const
        {
            return find(camera) || (mSeen.depth == OmwWgpu::TexFormat::Undefined && camera.getName() == "ShadowCamera");
        }
        // The shapes that draw() has for this camera (?wgcount=1). Before draw(), which forgets the map.
        void shapes(const osg::Camera& camera, std::vector<PartInView>& out) const
        {
            out.clear();
            if (const Map* map = find(camera))
                for (const DepthViews::Draw* d = mViews.begin(map->view); d != mViews.end(map->view); ++d)
                    out.push_back({ d->slot, d->part });
        }
        template <class GroupAt>
        void draw(const osg::Camera& camera, GroupAt&& groupAt)
        {
            // Once: a picture without a frameBegins() (a loading screen) uses the same cameras, and there today's path casts everything.
            std::uint32_t view = kNone;
            if (const Map* map = find(camera))
                view = map->view;
            mMaps.erase(std::remove_if(mMaps.begin(), mMaps.end(), [&](const Map& m) { return m.camera == &camera; }), mMaps.end());

            OmwWgpu::GenAccess::DepthPass pass;
            const WGPURenderPassEncoder encoder = mScene.takeDepthPass(pass);
            if (!encoder)
                return; // shadows are off: the map stays empty, on the old path too
            const double start = emscripten_get_now();
            mSeen.depth = pass.depth;
            mSeen.samples = pass.samples;
            mSeen.reversedZ = pass.conv.reversedZ;
            mSeen.flipY = pass.conv.flipY;
            if (view != kNone)
            {
                if (mGpu.shape() == mSeen)
                {
                    if (!std::exchange(mWritten, true))
                        mGpu.write(mViews);
                    mGpu.run(encoder, mViews, view, groupAt, counts.gpu);
                }
                else // never seen: the maps' format would have to change between two frames. Drawn from the next one on
                    counts.gpu.missing += static_cast<std::uint32_t>(mViews.end(view) - mViews.begin(view));
                if (counts.gpu.missing && !std::exchange(mSaidMissing, true))
                    std::printf("[gpu] wgen: %u claimed shapes could not cast a shadow this frame\n", counts.gpu.missing);
            }
            mScene.givePass();
            counts.ms += emscripten_get_now() - start;
        }

        struct Counts // of this frame
        {
            std::uint32_t maps = 0, old = 0; // drawn here, and left to the old path
            std::uint32_t groups = 0;
            DepthGpu::Counts gpu;
            double ms = 0; // inside OSG's cull and draw
        };
        Counts counts;

    private:
        struct Map
        {
            const osg::Camera* camera; // compared, never followed
            std::uint32_t view;
        };
        const Map* find(const osg::Camera& camera) const
        {
            for (auto it = mMaps.rbegin(); it != mMaps.rend(); ++it) // the newest: a camera may be walked twice
                if (it->camera == &camera)
                    return &*it;
            return nullptr;
        }

        OmwWgpu::GenAccess& mScene;
        DepthGpu mGpu;
        GroupAnswers mAnswers;
        DepthReady mReady;
        DepthViews mViews;
        DepthShape mSeen; // of the newest map, with the newest bias
        std::vector<Map> mMaps;
        bool mAll = false, mWalking = false, mWritten = false, mSaidMissing = false;
        // scratch
        GroupsInView mInView;
        std::vector<PartInView> mParts;
        std::vector<Plane> mPlanes;
    };
}
