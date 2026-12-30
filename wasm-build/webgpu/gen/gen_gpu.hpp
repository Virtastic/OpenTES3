// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part material, the device side of step 1 (docs/webgpu-engine/material.md): the shader copies,
// the bind group layouts, the materials' blocks and bind groups, the pipelines, and the answer whether a part can be drawn.
//
//   - Main thread only. Nothing waits: a pipeline is made with createRenderPipelineAsync, at most kInFlight at once, and
//     until it has landed the answer is Waiting. Textures, vertices and indices are the old path's, as wgpu_scene_gen.hpp hands them
//     out: a part is ready only after the old path has drawn it once.
//   - What the card refuses is Never and stays on the old path. Each creation runs in an error scope of its own: an error that
//     reached the page would send the tab to WebGL2.
//   - Groups 0 and 2 keep a reference on what they name and are compared by handle, so a handle never comes back as another
//     object. A material's group is told by its number (MaterialTable::mapsVersion).
//   - No page value is read here: the text of the shader file comes in through setPack().
#pragma once

#include "../wgpu_scene_gen.hpp"
#include "gen_material.hpp"
#include "gen_pack.hpp"

#include <functional>
#include <memory>

namespace omw::gen
{
    // All that recording one part takes. The handles live until the texture, the mesh or the pass goes (see Gpu); whoever keeps one
    // longer takes a reference.
    struct DrawBinding
    {
        WGPURenderPipeline pipeline = nullptr;
        WGPUBindGroup material = nullptr; // bind group 1
        WGPUBuffer vertices = nullptr; // slot 0, bound at 0
        WGPUBuffer indices = nullptr;
        WGPUIndexFormat indexFormat = WGPUIndexFormat_Uint16;
        WGPUBuffer constant = nullptr; // slot 2, 16 bytes at 0; null: the pipeline does not read it
        bool inOrder = false; // the parts of its group are drawn in their own order: the later ones test for the depth of the first
        std::uint64_t perDrawOffset = 0; // slot 1, in `vertices`
        bool readsPerDraw = false; // else slot 1 is not bound
        std::uint32_t firstIndex = 0, indexCount = 0;
        std::int32_t baseVertex = 0;
        // Slot 3 (kGroupBuffer) is the group's number: uint32 at location 7, stride 4, one an instance; bound at 4 * GroupHandle::slot.
    };

    // Bind group 0. Whole buffers; they are the frame's owner's.
    struct FrameBuffers
    {
        WGPUBuffer frame = nullptr, frame2 = nullptr, groups = nullptr, lights = nullptr, groupLights = nullptr;
        WGPUBuffer cells = nullptr; // ManyLamps::buffer(), with LampOptions::cells only
        bool operator==(const FrameBuffers& o) const
        {
            return frame == o.frame && frame2 == o.frame2 && groups == o.groups && lights == o.lights && groupLights == o.groupLights
                && cells == o.cells;
        }
    };
    struct PassMaps
    {
        WGPUTextureView view[3] = {}; // kPassMapNames
        WGPUSampler smp[3] = {};
    };

    // The maps the scene pass was last drawn with, kept from that draw to the next picture's beginning, which records with them. In between
    // they may be given back: shadow maps when the card has no memory for them, or for another size of them. So each is held by a reference:
    // it stays a handle one may name, though its texture may be destroyed. `ids`: the textures behind them (GenAccess::Listener).
    class KeptMaps
    {
    public:
        KeptMaps() = default;
        ~KeptMaps() { hold({}); }
        KeptMaps(const KeptMaps&) = delete;
        KeptMaps& operator=(const KeptMaps&) = delete;

        // The scene pass draws. False: a map that the recordings name is destroyed, so none of them may run in this picture.
        bool seen(const PassMaps& now, const void* const (&ids)[3]);
        // This texture is gone, or is another one now. In an open frame it lives until the submit, and the draw that comes sees the new one.
        void gone(const void* id, bool inFrame);
        void destroyed() { mDead = true; } // all shadow maps, at once
        // A picture begins. False: the old path makes it, and seen() will have the new maps.
        bool begins();
        const PassMaps& maps() const { return mMaps; }

    private:
        void hold(const PassMaps&);
        PassMaps mMaps;
        const void* mIds[3] = {};
        bool mDead = false;
        bool mMoved = false; // shadow maps were given back in an open frame, and nothing has been drawn since
    };

    // Step 2 (LIGHT.md), each behind a switch of its own. Without them the layouts and the shaders' text are step 1's.
    struct LampOptions
    {
        bool cells = false; // the lamps by cell: every copy is rewritten as it is loaded (lampCellsWgsl)
        // Shadows of the lamps (lampShadowWgsl): the layout of bind group 3, asked for again after a lost device. Empty: none.
        std::function<WGPUBindGroupLayout()> shadows;
    };

    class Gpu final : public Assets
    {
    public:
        static constexpr int kInFlight = 8;

        Gpu(OmwWgpu::GenAccess& scene, MaterialTable& table, LampOptions lamps = {});
        ~Gpu() override;
        Gpu(const Gpu&) = delete;
        Gpu& operator=(const Gpu&) = delete;

        // The shader file, once (gen_pack.hpp). `stamp`: the bake's content.hash. Empty text: there is none, and every answer is
        // Never. Before it, every answer is Waiting.
        void setPack(std::string text, std::string_view stamp, Surface surface = Surface::Solid);

        // ---- once a frame, before GroupAnswers::refresh() ----------------------------------------------------------------------
        // Writes the blocks of new materials, starts pipelines that waited for room and looks at what the scene pass is made of. True: it is another pass than before, and every
        // group has to be asked about again (GroupAnswers::again()).
        bool beginFrame();

        // ---- Assets ---------------------------------------------------------------------------------------------------------------
        Readiness pipeline(const MaterialDesc&, const Mesh&) override; // its vertices and indices included
        Readiness texture(std::uint64_t id) override;

        // ---- for recording ----------------------------------------------------------------------------------------------------------
        bool draw(const Part&, DrawBinding&); // false: not ready
        WGPUBindGroup frameGroup(const FrameBuffers&); // the same handle for the same buffers
        WGPUBindGroup passGroup(const PassMaps&); // the same handle for the same views and samplers
        // Bind group 1 of a solid or cut-out material, for whoever draws with shaders of its own (gen_depth_gpu.hpp); Gpu keeps both.
        // Null: no such material, or one of its textures is not there.
        WGPUBindGroupLayout surfaceLayout();
        WGPUBindGroup surfaceGroup(MaterialHandle);

        // ---- what went (GenAccess::Listener, passed on by its owner) -------------------------------------------------------------------
        // The other two are for GroupAnswers alone: geometryGone(id) is meshGone(id) there, buffersMoved() is again().
        void textureGone(const void* id);
        void samplersChanged();

        // The device is lost: nothing is released, all of it is made again on demand.
        void deviceLost();

        // Whether the module reads this member of the material's block (today's name), and that map; for ?wgen=check.
        bool reads(std::uint64_t module, bool fragment, std::string_view member) const;
        std::uint32_t maps(std::uint64_t fragmentModule, Surface surface = Surface::Solid) const; // bits, by the surface's maps

        struct Counts
        {
            std::uint32_t pipelines = 0, inFlight = 0, queued = 0, refused = 0, materialGroups = 0, pages = 0;
        };
        Counts counts() const;

    private:
        struct Impl;
        std::unique_ptr<Impl> mImpl;
    };

    // Fetches gen-wgsl.txt from beside the page and hands it to setPack(); `stamp`: /resources/shaders/wgsl/content.hash. Once, and only
    // with the switch on. `gpu` has to live as long as the page.
    // `surface`: the copies of the ground and of cut-outs are files beside it (.ground, .cutout), fetched only when those are wanted.
    void fetchPack(Gpu& gpu, const std::string& stamp, Surface surface = Surface::Solid); // gen_pack_fetch.cpp
}
