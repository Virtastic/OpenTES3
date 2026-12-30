// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2 (docs/webgpu-engine/SHADOW.md): depth-only views, what can be decided without a card. A
// depth-only view is a shadow map that the new path draws groups into: the sun's cascades now, a lamp's map later.
//
// The new and the old path draw into the same map in the same pass. A map keeps the nearest depth, so the order does not matter;
// what has to be the same is the place, the depth's range, the bias, and that no face is culled.
//
// No bundles here, unlike the picture (gen_record.hpp). A depth-only draw binds nothing of its own: the vertices of nearly every shape
// lie in the same few buffers, there is no material, and the place comes by the draw's firstInstance, which a direct draw may
// always use. So one call a shape is all, only shapes in view are asked of the card, and nothing recorded can go stale.
//
// Pure: no OSG, no webgpu.h. Host test: wasm-build/webgpu/test/gen_depth_test.cpp.
#pragma once

#include "gen_cull.hpp"
#include "gen_cutout.hpp"
#include "gen_material.hpp"
#include "gen_types.hpp"

#include "../scene_logic.hpp"
#include "../wg_shadows.hpp"

#include <algorithm>
#include <array>
#include <cstdint>
#include <string_view>
#include <tuple>
#include <unordered_set>
#include <utility>
#include <vector>

namespace omw::gen
{
    // What the pass is made of, and how its casters are pushed back. Every pipeline is for exactly one of these.
    struct DepthShape
    {
        OmwWgpu::TexFormat depth = OmwWgpu::TexFormat::Undefined; // Undefined: no such pass was seen yet
        std::uint32_t samples = 1;
        bool reversedZ = false, flipY = true;
        float offsetFactor = 0, offsetUnits = 0; // glPolygonOffset
        bool operator==(const DepthShape& o) const
        {
            return depth == o.depth && samples == o.samples && reversedZ == o.reversedZ && flipY == o.flipY
                && offsetFactor == o.offsetFactor && offsetUnits == o.offsetUnits;
        }
        bool operator!=(const DepthShape& o) const { return !(*this == o); }
        OmwWgpu::PassConvention convention() const
        {
            OmwWgpu::PassConvention c;
            c.reversedZ = reversedZ;
            c.flipY = flipY;
            return c;
        }
    };

    // instance_index holds firstInstance in WebGPU, so a shape finds its group's matrix without a vertex buffer of numbers.
    constexpr std::string_view kDepthWgsl = R"(
@group(0) @binding(0) var<storage, read> places: array<mat4x4f>;
@vertex fn main(@location(0) position: vec3f, @builtin(instance_index) place: u32) -> @builtin(position) vec4f {
    return places[place] * vec4f(position, 1.0);
}
)";

    // Leaves, fences: today's shadowcasting.vert and .frag for a caster with an alpha test and no blending (`alphaTestShadows` is false for
    // those, and its text never scales the alpha by the mip level, as the picture's does). Group 1 is the material's own from the picture
    // (gen_gpu.hpp): m[2] is its diffuse colour, m[6].y alphaRef, m[7].w colorMode. `test`: gen_cutout.hpp's, GL's number.
    constexpr std::string_view kTestedDepthWgsl = R"(
@group(0) @binding(0) var<storage, read> places: array<mat4x4f>;
@group(1) @binding(0) var<uniform> m: array<vec4f, 10>;
@group(1) @binding(1) var diffuseMap: texture_2d<f32>;
@group(1) @binding(2) var diffuseSampler: sampler;
override test: u32 = 0x0204u;
struct Out {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
    @location(1) alpha: f32,
}
@vertex fn main(@location(0) position: vec3f, @location(1) uv: vec2f, @builtin(instance_index) place: u32) -> Out {
    return Out(places[place] * vec4f(position, 1.0), uv, m[2].a);
}
@vertex fn coloured(@location(0) position: vec3f, @location(1) uv: vec2f, @location(2) colour: vec4f, @builtin(instance_index) place: u32) -> Out {
    return Out(places[place] * vec4f(position, 1.0), uv, colour.a);
}
@fragment fn cut(in: Out) {
    let a = textureSample(diffuseMap, diffuseSampler, in.uv).a * in.alpha;
    let r = m[6].y;
    var passes = true;
    switch test {
        case 0x0201u: { passes = a < r; }
        case 0x0202u: { passes = a == r; }
        case 0x0203u: { passes = a <= r; }
        case 0x0204u: { passes = a > r; }
        case 0x0205u: { passes = a != r; }
        case 0x0206u: { passes = a >= r; }
        default: {}
    }
    if (!passes) { discard; }
}
)";
    static_assert(offsetof(GpuMaterial, diffuse) == 32 && offsetof(GpuMaterial, alphaRef) == 100 && offsetof(GpuMaterial, colorMode) == 124
        && sizeof(GpuMaterial) == 160 && kMaterialBlock == 0 && mapTexture(Map_Diffuse) == 1 && mapSampler(Map_Diffuse) == 2);
    constexpr std::int32_t kColourIsMaterial = 2; // colorMode of a shape whose vertex colours stand for its material's

    // The GL state that every solid caster is drawn with (MWShadowTechnique::createShaders): the scene's bias, both faces, the nearest
    // depth. derivePipelineState turns it into WebGPU's, as for the old path's casters.
    inline OmwWgpu::GlDrawState depthState(const DepthShape& shape)
    {
        OmwWgpu::GlDrawState g;
        g.depthTest = g.depthWrite = true;
        g.depthFunc = OmwWgpu::Gl::LESS;
        g.cull = false;
        g.polygonOffset = true;
        g.offsetFactor = shape.offsetFactor;
        g.offsetUnits = shape.offsetUnits;
        return g;
    }

    // One pipeline. Shapes differ in how their position is stored, those with a test also in where the rest lies and what passes.
    struct DepthKey
    {
        OmwWgpu::VertexFormat format = OmwWgpu::VertexFormat::Invalid;
        std::uint32_t offset = 0, stride = 0;
        OmwWgpu::Topology topology = OmwWgpu::Topology::TriangleList;
        OmwWgpu::IndexFormat strip = OmwWgpu::IndexFormat::Undefined; // of a strip only
        std::uint32_t test = kTestAlways; // kTestAlways: solid, and the rest is not looked at
        OmwWgpu::VertexFormat uv = OmwWgpu::VertexFormat::Invalid, colour = OmwWgpu::VertexFormat::Invalid; // colour: Invalid without
        std::uint32_t uvOffset = 0, colourOffset = 0;
        bool operator<(const DepthKey& o) const
        {
            return std::tie(format, offset, stride, topology, strip, test, uv, colour, uvOffset, colourOffset)
                < std::tie(o.format, o.offset, o.stride, o.topology, o.strip, o.test, o.uv, o.colour, o.uvOffset, o.colourOffset);
        }
    };
    // False: the shape has no position of its own a vertex, or is not made of triangles.
    inline bool depthKeyOf(const std::vector<std::pair<OmwWgpu::VertexSlot, std::uint32_t>>& slots,
        const std::vector<OmwWgpu::VertexAttributeDesc>& attributes, OmwWgpu::Topology topology,
        OmwWgpu::IndexFormat indexFormat, DepthKey& out)
    {
        const bool strip = topology == OmwWgpu::Topology::TriangleStrip;
        if (!strip && topology != OmwWgpu::Topology::TriangleList)
            return false;
        for (std::size_t i = 0; i < slots.size() && i < attributes.size(); ++i)
            if (slots[i].first == OmwWgpu::VertexSlot::Position)
            {
                out.format = attributes[i].format;
                out.offset = attributes[i].offset;
                out.stride = attributes[i].stride;
                out.topology = topology;
                out.strip = strip ? indexFormat : OmwWgpu::IndexFormat::Undefined;
                return out.format != OmwWgpu::VertexFormat::Invalid && out.stride != 0;
            }
        return false;
    }

    // The rest of a cut-out's key, after depthKeyOf(). False: it cannot be tested as today's shadow pass does it: no texture coordinates of
    // its own, or vertex colours that the material asks for and the shape does not have.
    inline bool testedKeyOf(const std::vector<std::pair<OmwWgpu::VertexSlot, std::uint32_t>>& slots,
        const std::vector<OmwWgpu::VertexAttributeDesc>& attributes, std::uint32_t test, std::int32_t colorMode, DepthKey& out)
    {
        out.test = test;
        for (std::size_t i = 0; i < slots.size() && i < attributes.size(); ++i)
        {
            if (attributes[i].buffer != OmwWgpu::PerVertexBuffer || attributes[i].stride != out.stride)
                continue;
            if (slots[i] == std::pair{ OmwWgpu::VertexSlot::TexCoord, 0u })
            {
                out.uv = attributes[i].format;
                out.uvOffset = attributes[i].offset;
            }
            else if (slots[i].first == OmwWgpu::VertexSlot::Color && colorMode == kColourIsMaterial)
            {
                out.colour = attributes[i].format;
                out.colourOffset = attributes[i].offset;
            }
        }
        return test > kTestNever && test < kTestAlways && out.uv != OmwWgpu::VertexFormat::Invalid
            && (colorMode != kColourIsMaterial || out.colour != OmwWgpu::VertexFormat::Invalid);
    }

    // World to the pass's clip space, in double: `worldToView` and `projection` as the camera has them, GL's depth from -1 to 1.
    // The bridge's StateInputs::remap for a caster, whose state always says NEGATIVE_ONE_TO_ONE.
    inline void depthWorldToClip(
        const double (&worldToView)[16], const double (&projection)[16], const DepthShape& shape, double (&out)[16])
    {
        double p[16];
        std::copy(std::begin(projection), std::end(projection), p);
        if (shape.reversedZ)
            omw::wg::shadows::remapGlProjection(p, true);
        else
            omw::wg::shadows::remapGlProjectionForClip(p, false);
        if (shape.flipY)
            for (int r = 0; r < 4; ++r)
                p[r * 4 + 1] = -p[r * 4 + 1];
        for (int r = 0; r < 4; ++r)
            for (int c = 0; c < 4; ++c)
            {
                out[r * 4 + c] = 0;
                for (int k = 0; k < 4; ++k)
                    out[r * 4 + c] += worldToView[r * 4 + k] * p[k * 4 + c];
            }
    }

    // The frame's depth-only views: where every group in them stands, one after the other in one buffer, and what each view draws.
    class DepthViews
    {
    public:
        using Matrix = std::array<float, 16>;
        struct Draw
        {
            std::uint32_t slot = kNone, part = 0;
            std::uint32_t place = 0; // the matrix, and the draw's firstInstance
            bool operator==(const Draw& o) const { return slot == o.slot && part == o.part && place == o.place; }
        };

        void newFrame()
        {
            mMatrices.clear();
            mDraws.clear();
            mEnds.clear();
        }

        // `parts` as ViewTest::test() gave them, by slot. Returns the view's number.
        std::uint32_t add(const double (&worldToClip)[16], const std::vector<PartInView>& parts, const ViewTest& test)
        {
            std::uint32_t slot = kNone;
            bool in = false;
            for (const PartInView& p : parts)
            {
                if (p.slot != slot)
                {
                    slot = p.slot;
                    const double *origin, *axes;
                    in = test.place(slot, origin, axes);
                    if (in)
                        mMatrices.push_back(placed(worldToClip, origin, axes));
                }
                if (in)
                    mDraws.push_back({ p.slot, p.part, static_cast<std::uint32_t>(mMatrices.size() - 1) });
            }
            mEnds.push_back(mDraws.size());
            return static_cast<std::uint32_t>(mEnds.size() - 1);
        }

        const std::vector<Matrix>& matrices() const { return mMatrices; }
        const Draw* begin(std::uint32_t view) const { return mDraws.data() + (view == 0 ? 0 : mEnds[view - 1]); }
        const Draw* end(std::uint32_t view) const { return mDraws.data() + mEnds[view]; }
        std::size_t views() const { return mEnds.size(); }

    private:
        static Matrix placed(const double (&clip)[16], const double* origin, const double* axes)
        {
            Matrix out;
            for (int c = 0; c < 4; ++c)
            {
                for (int i = 0; i < 3; ++i)
                    out[i * 4 + c] = static_cast<float>(
                        axes[i * 3] * clip[c] + axes[i * 3 + 1] * clip[4 + c] + axes[i * 3 + 2] * clip[8 + c]);
                out[12 + c] = static_cast<float>(
                    origin[0] * clip[c] + origin[1] * clip[4 + c] + origin[2] * clip[8 + c] + clip[12 + c]);
            }
            return out;
        }

        std::vector<Matrix> mMatrices;
        std::vector<Draw> mDraws;
        std::vector<std::size_t> mEnds; // of the views' draws
    };

    // Which groups cannot cast from the new path yet. While one of them is claimed the old path draws all claimed casters: its walk leaves
    // out all or none, by one mask bit.
    class DepthReady
    {
    public:
        void apply(const WorldChanges& changes)
        {
            if (changes.everythingLeft)
                mWaiting.clear();
            for (const GroupHandle& h : changes.left)
                mWaiting.erase(h.slot);
            for (const WorldChanges::Enter& e : changes.entered) // until an answer says otherwise
                mWaiting.insert(e.handle.slot);
        }
        void tell(const std::vector<Answer>& answers)
        {
            for (const Answer& a : answers)
                if (a.state == Readiness::Ready)
                    mWaiting.erase(a.group.slot);
                else
                    mWaiting.insert(a.group.slot);
        }
        template <class Claimed>
        bool all(Claimed&& claimed) const
        {
            return std::none_of(mWaiting.begin(), mWaiting.end(), claimed);
        }

    private:
        std::unordered_set<std::uint32_t> mWaiting; // slots; few, but after a loading screen
    };
}
