// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild (docs/webgpu-engine/PLAN.md): the only door from the new path (gen/) into today's scene
// (wgpu_scene.cpp). Until the old path is gone both draw from the same textures, vertices and indices.
//
//   - Main thread only. Nothing here uploads, compiles or waits: what the old path has not put on the card yet is No.
//   - A handle that is given out is alive until the next submit. Whoever keeps it longer (a bind group, a bundle) takes a
//     reference or listens; a buffer or texture that went is destroyed after the submit, reference or not, and a command
//     buffer that names it is refused whole. So: what the listener names is drawn no more from the next frame on.
//   - Null while the switch is off (Scene::gen()): then the scene does nothing for it.
#pragma once

#include "scene_logic.hpp"

#include <webgpu/webgpu.h>

#include <array>
#include <cstdint>
#include <string_view>
#include <utility>
#include <vector>

namespace OmwWgpu
{
    struct TextureSource;

    struct GenAccess
    {
        enum class Has : std::uint8_t
        {
            No, // not on the card yet, or as another version
            Yes,
            Never,
        };

        virtual ~GenAccess() = default;

        // ---- textures ---------------------------------------------------------------------------------------------------
        // The texture as the old path last uploaded it. Never: not a plain 2D one that a filtering sampler may read.
        virtual Has texture(const void* id, WGPUTextureView& view) = 0;
        virtual WGPUSampler sampler(const SamplerDesc&) = 0; // never released
        // What a draw of today would bind for a map of the pass (shadowTexture0, shadowTexture1, sky): cascade layers, the
        // stand-ins and their compare samplers included. `source` may be null. Asked every frame: any of it may change.
        virtual void passMap(const TextureSource* source, TextureDim, TextureSample, std::string_view name,
            WGPUTextureView& view, WGPUSampler& smp)
            = 0;

        // ---- vertices and indices ---------------------------------------------------------------------------------------
        struct MeshPlace
        {
            WGPUBuffer vertices = nullptr, indices = nullptr;
            std::uint64_t perDrawOffset = 0; // vertex buffer slot 1 (BIND_OVERALL arrays); slot 0 is bound at 0
            std::uint32_t vertexStride = 0, drawStride = 0;
            std::int32_t baseVertex = 0;
            std::uint32_t firstIndex = 0, indexCount = 0;
            IndexFormat indexFormat = IndexFormat::Uint16;
            Topology topology = Topology::TriangleList;
            // Good until the geometry is uploaded again or goes.
            const std::vector<VertexAttributeDesc>*perVertex = nullptr, *perDraw = nullptr;
            const std::vector<std::pair<VertexSlot, std::uint32_t>>*perVertexSlots = nullptr, *perDrawSlots = nullptr;
        };
        // Never: instanced. A streamed geometry (skinning) and one drawn without indices are never on the card in this
        // form, so they stay No: whoever reads the scene leaves them out.
        virtual Has mesh(const void* geometry, std::uint64_t version, const void* primitive, std::uint32_t primitiveVersion,
            MeshPlace& out)
            = 0;
        // What indices of today's lists are read with (vec4(0, 0, 0, 1), vertex buffer slot of ConstantBuffer).
        virtual WGPUBuffer constantAttribute() const = 0;

        // ---- the scene pass ---------------------------------------------------------------------------------------------
        struct PassShape
        {
            std::array<TexFormat, 4> colors{};
            std::uint8_t colorCount = 0, opaqueAlpha = 0, samples = 1;
            TexFormat depth = TexFormat::Undefined;
            PassConvention conv;
            std::uint32_t width = 0, height = 0; // not part of what `serial` watches
            std::uint32_t serial = 0; // 0: there was none yet
        };
        // Of the newest pass that takePass() gave out.
        virtual const PassShape& mainPass() const = 0;
        // The open pass, with everything drawn so far handed to it; null: none open, or shadows are off and it is muted.
        // From here to givePass() nothing else draws. Viewport and scissor are as the old path left them.
        virtual WGPURenderPassEncoder takePass() = 0;
        // The old path goes on and takes nothing as bound.
        virtual void givePass() = 0;
        // The same for a pass that has only a depth, a shadow map: null also when the open one has colours. mainPass() stays. The map may be
        // smaller than the engine's texture; the viewport is right already. givePass() after it as well.
        struct DepthPass
        {
            TexFormat depth = TexFormat::Undefined;
            std::uint8_t samples = 1;
            PassConvention conv;
        };
        virtual WGPURenderPassEncoder takeDepthPass(DepthPass&) { return nullptr; }

        // ---- what went ----------------------------------------------------------------------------------------------------
        struct Listener
        {
            virtual ~Listener() = default;
            virtual void textureGone(const void* id) = 0; // or it is another one now
            virtual void geometryGone(const void* id) = 0; // a geometry or a primitive set; or it lies elsewhere now
            virtual void buffersMoved() = 0; // an arena has a new buffer
            virtual void samplersChanged() = 0; // the filters were set again
            virtual void passMapsGone() = 0; // shadow maps were destroyed at once, not after the submit (memory ran out)
            virtual void submitted() = 0; // the frame's commands are queued, and what it replaced is destroyed
        };
        virtual void listen(Listener*) = 0; // one; null: nobody
    };

    // The names of webgpu.h for those of scene_logic.hpp, as today's scene translates them.
    WGPUVertexFormat wgpuFormat(VertexFormat);
    WGPUTextureFormat wgpuFormat(TexFormat);
    WGPUIndexFormat wgpuFormat(IndexFormat);
    WGPUCompareFunction wgpuCompare(CompareFunc);
    WGPUPrimitiveTopology wgpuTopology(Topology);
    WGPUTextureViewDimension wgpuDimension(TextureDim);
    WGPUTextureSampleType wgpuSample(TextureSample);
}
