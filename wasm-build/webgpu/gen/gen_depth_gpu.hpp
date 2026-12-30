// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2: draws groups into depth-only passes (gen_depth.hpp says why without bundles). Main thread only.
//
//   between two frames   GroupAnswers::refresh(table, this, told): can a group's shapes be drawn? Pipelines are made as they are asked for
//   in the cull          DepthViews::newFrame(), add() for every map
//   in the first pass    write(views); then run() in each pass that takeDepthPass() gave out
//
// Leaves and fences need their texture to know where they are solid: they are drawn with the bind group that the picture has for their
// material (SurfaceGroups), so nothing is bound twice and a changed texture or filter comes by itself. Without SurfaceGroups they are Never.
// The ground is Ready and not drawn: the old path casts its shadow (it has no Group_CastsSun).
#pragma once

#include "../wgpu_scene_gen.hpp"
#include "gen_depth.hpp"
#include "gen_material.hpp"

#include <functional>
#include <map>
#include <memory>

namespace omw::gen
{
    // The picture's materials, from Gpu and its MaterialTable.
    struct SurfaceGroups
    {
        std::function<WGPUBindGroupLayout()> layout; // of bind group 1; asked for again after a lost device
        std::function<WGPUBindGroup(MaterialHandle)> group; // null: one of its textures is not there
        std::function<const MaterialDesc*(MaterialHandle)> desc; // null: no such material (any more)
    };

    class DepthGpu final : public Assets
    {
    public:
        explicit DepthGpu(OmwWgpu::GenAccess& scene, SurfaceGroups surfaces = {})
            : mScene(scene)
            , mSurfaces(std::move(surfaces))
        {
        }
        ~DepthGpu() override;
        DepthGpu(const DepthGpu&) = delete;
        DepthGpu& operator=(const DepthGpu&) = delete;

        // True: another one than before, and every group has to be asked about again.
        bool shape(const DepthShape&);
        const DepthShape& shape() const { return mShape; }

        Readiness pipeline(const MaterialDesc&, const Mesh&) override;
        Readiness texture(std::uint64_t) override { return Readiness::Ready; }

        struct Counts
        {
            std::uint32_t draws = 0;
            std::uint64_t triangles = 0;
            std::uint32_t missing = 0; // in the map and claimed, but not on the card: a shadow that is not there in this frame
        };
        // Once a frame, after the last add(): where everything stands.
        void write(const DepthViews&);
        // `groupAt(slot) -> const Group*`. Leaves the encoder with things bound: givePass() comes after it.
        template <class GroupAt>
        void run(WGPURenderPassEncoder encoder, const DepthViews& views, std::uint32_t view, GroupAt&& groupAt, Counts& counts)
        {
            mBatch.clear();
            for (const DepthViews::Draw* d = views.begin(view); d != views.end(view); ++d)
            {
                const Group* g = groupAt(d->slot);
                if (!g || d->part >= g->parts.size() || !place(g->parts[d->part], d->place))
                    ++counts.missing;
            }
            encode(encoder, counts);
        }

        // Nothing is released, all of it is made again on demand.
        void deviceLost();

    private:
        struct Pipe
        {
            WGPURenderPipeline pipeline = nullptr;
            Readiness state = Readiness::Waiting;
            ~Pipe();
        };
        struct Item
        {
            WGPURenderPipeline pipeline = nullptr;
            WGPUBindGroup material = nullptr; // of a cut-out only
            WGPUBuffer vertices = nullptr, indices = nullptr;
            WGPUIndexFormat format = WGPUIndexFormat_Uint16;
            std::uint32_t first = 0, count = 0, place = 0;
            std::int32_t base = 0;
            bool list = false;
        };
        std::shared_ptr<Pipe> pipe(const DepthKey&);
        bool make();
        bool makeTested();
        // What `mesh` is drawn with, if it is on the card and can be drawn at all.
        OmwWgpu::GenAccess::Has keyOf(const MaterialDesc*, const Mesh&, OmwWgpu::GenAccess::MeshPlace&, DepthKey&);
        bool place(const Part&, std::uint32_t place);
        void encode(WGPURenderPassEncoder, Counts&);

        OmwWgpu::GenAccess& mScene;
        const SurfaceGroups mSurfaces;
        DepthShape mShape;
        std::map<DepthKey, std::shared_ptr<Pipe>> mPipes;
        WGPUShaderModule mModule = nullptr, mTestedModule = nullptr;
        WGPUBindGroupLayout mGroupLayout = nullptr;
        WGPUPipelineLayout mLayout = nullptr, mTestedLayout = nullptr;
        WGPUBuffer mPlaces = nullptr;
        std::uint64_t mRoom = 0; // matrices
        WGPUBindGroup mGroup = nullptr;
        std::vector<Item> mBatch;
    };
}
