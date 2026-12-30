// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part material: what gen_gpu.cpp decides without a card. The file with the new shader copies,
// the bind group layouts, a material's fixed-function state as one number, and which vertex buffer feeds which input.
// Pure: no OSG, no webgpu.h, C++17; host test: test/gen_pack_test.cpp.
#pragma once

#include "../scene_logic.hpp"
#include "gen_material.hpp"

#include <charconv>
#include <cmath>
#include <optional>
#include <string>

namespace omw::gen
{
    namespace scene = OmwWgpu;

    // ---- names ------------------------------------------------------------------------------------------------------------
    // The first 16 hex digits of a shader's sha256, as the bake names its files. 0: not such a name.
    inline std::uint64_t hashOfName(std::string_view hex16)
    {
        std::uint64_t v = 0;
        if (hex16.size() != 16)
            return 0;
        const auto r = std::from_chars(hex16.data(), hex16.data() + 16, v, 16);
        return r.ec == std::errc() && r.ptr == hex16.data() + 16 ? v : 0;
    }

    // ---- the file ---------------------------------------------------------------------------------------------------------
    // gen-wgsl.mjs writes one text file. It is fetched only with ?wgen=1 and is no part of openmw.data.
    //   omw-gen-wgsl 1 <content.hash of the bake it was made from> <programs> <modules>
    //   p <vertex hash> <fragment hash>
    //   m <hash> <vert|frag> <bytes of WGSL> <bytes of its sidecar>, then both texts and a line end
    class ShaderPack
    {
    public:
        struct Module
        {
            std::string_view wgsl, reflect;
        };
        // False: nothing can be used, and `error` says why. The whole file or none of it.
        bool read(std::string text, std::string_view stamp, std::string& error)
        {
            clear();
            mText = std::move(text);
            std::string_view rest = mText;
            const auto fail = [&](const char* why) {
                error = why;
                clear();
                return false;
            };
            std::vector<std::string_view> w = words(line(rest));
            std::size_t programs = 0, modules = 0;
            if (w.size() != 5 || w[0] != "omw-gen-wgsl" || w[1] != "1" || !number(w[3], programs) || !number(w[4], modules))
                return fail("not a file of this version");
            if (w[2] != stamp)
                return fail("made from another shader bake");
            for (std::size_t i = 0; i < programs; ++i)
            {
                w = words(line(rest));
                const std::uint64_t v = w.size() == 3 ? hashOfName(w[1]) : 0, f = w.size() == 3 ? hashOfName(w[2]) : 0;
                if (!v || !f || w[0] != "p")
                    return fail("a program line is broken");
                mPrograms.emplace_back(v, f);
            }
            std::sort(mPrograms.begin(), mPrograms.end());
            for (std::size_t i = 0; i < modules; ++i)
            {
                w = words(line(rest));
                std::size_t wgsl = 0, reflect = 0;
                const std::uint64_t h = w.size() == 5 ? hashOfName(w[1]) : 0;
                if (!h || w[0] != "m" || (w[2] != "vert" && w[2] != "frag") || !number(w[3], wgsl) || !number(w[4], reflect))
                    return fail("a module line is broken");
                if (wgsl > rest.size() || reflect > rest.size() - wgsl || rest.size() - wgsl - reflect < 1
                    || rest[wgsl + reflect] != '\n')
                    return fail("it is cut short");
                mModules[w[2] == "frag"][h] = Module{ rest.substr(0, wgsl), rest.substr(wgsl, reflect) };
                rest.remove_prefix(wgsl + reflect + 1);
            }
            if (!rest.empty())
                return fail("it is longer than it says");
            for (const auto& [v, f] : mPrograms)
                if (!mModules[0].count(v) || !mModules[1].count(f))
                    return fail("a program without its module");
            return true;
        }
        void clear()
        {
            mPrograms.clear();
            mModules[0].clear();
            mModules[1].clear();
            mText.clear();
        }
        bool hasProgram(std::uint64_t vertex, std::uint64_t fragment) const
        {
            return std::binary_search(mPrograms.begin(), mPrograms.end(), std::make_pair(vertex, fragment));
        }
        const Module* module(std::uint64_t hash, bool fragment) const
        {
            const auto it = mModules[fragment].find(hash);
            return it == mModules[fragment].end() ? nullptr : &it->second;
        }
        const std::vector<std::pair<std::uint64_t, std::uint64_t>>& programs() const { return mPrograms; }

    private:
        static std::string_view line(std::string_view& rest)
        {
            const std::size_t end = rest.find('\n');
            const std::string_view l = rest.substr(0, end);
            rest.remove_prefix(end == std::string_view::npos ? rest.size() : end + 1);
            return l;
        }
        static std::vector<std::string_view> words(std::string_view l)
        {
            std::vector<std::string_view> out;
            while (!l.empty() && out.size() < 8)
            {
                const std::size_t end = l.find(' ');
                out.push_back(l.substr(0, end));
                l.remove_prefix(end == std::string_view::npos ? l.size() : end + 1);
            }
            return out;
        }
        static bool number(std::string_view s, std::size_t& out)
        {
            const auto r = std::from_chars(s.data(), s.data() + s.size(), out);
            return !s.empty() && r.ec == std::errc() && r.ptr == s.data() + s.size();
        }
        std::string mText; // the views point into it
        std::vector<std::pair<std::uint64_t, std::uint64_t>> mPrograms;
        std::unordered_map<std::uint64_t, Module> mModules[2];
    };

    // ---- the bind group layouts ---------------------------------------------------------------------------------------------
    // One layout per group for every material and program: a program may leave out what the layout has. So all pipelines share one
    // pipeline layout, and groups 0 and 2 stay bound from the first draw of a bundle to its last.
    enum class Slot : std::uint8_t
    {
        Uniform,
        Storage, // read only
        Texture, // 2D, filterable
        DepthTexture, // 2D
        Sampler,
        CompareSampler,
    };
    enum Stage : std::uint8_t
    {
        Stage_Vertex = 1,
        Stage_Fragment = 2,
    };
    struct LayoutEntry
    {
        std::uint8_t group, binding, stages;
        Slot slot;
        std::uint32_t minSize; // of a buffer: told to WebGPU, so that it is not checked again at every draw
    };
    constexpr std::uint32_t kFrameBlockSize = 512;
    inline std::vector<LayoutEntry> layoutEntries(std::uint32_t group, Surface surface = Surface::Solid)
    {
        constexpr std::uint8_t both = Stage_Vertex | Stage_Fragment;
        std::vector<LayoutEntry> out;
        const auto add = [&](std::uint32_t binding, std::uint8_t stages, Slot slot, std::uint32_t size = 0) {
            out.push_back({ static_cast<std::uint8_t>(group), static_cast<std::uint8_t>(binding), stages, slot, size });
        };
        if (group == Bind_Frame)
        {
            add(Frame_Block, both, Slot::Uniform, kFrameBlockSize);
            add(Frame_Block2, both, Slot::Uniform, sizeof(GpuFrameBlock2));
            add(Frame_Groups, both, Slot::Storage, sizeof(GpuGroupMatrices));
            add(Frame_Lights, Stage_Fragment, Slot::Storage, sizeof(GpuLight));
            add(Frame_GroupLights, Stage_Fragment, Slot::Storage, sizeof(GpuGroupLights));
        }
        else if (group == Bind_Material)
        {
            add(kMaterialBlock, both, Slot::Uniform, blockSize(surface));
            for (std::uint32_t m = 0; m < mapCount(surface); ++m)
            {
                add(mapTexture(m), Stage_Fragment, Slot::Texture);
                add(mapSampler(m), Stage_Fragment, Slot::Sampler);
            }
        }
        else if (group == Bind_Pass)
            for (std::uint32_t m = 0; m < std::size(kPassMapNames); ++m)
            {
                const bool sky = kPassMapNames[m] == "sky";
                add(2 * m, Stage_Fragment, sky ? Slot::Texture : Slot::DepthTexture);
                add(2 * m + 1, Stage_Fragment, sky ? Slot::Sampler : Slot::CompareSampler);
            }
        return out;
    }
    // Does a module fit the layouts? Its sidecar names its uniform blocks, textures and samplers. Empty: it does; else what does not.
    inline std::string misfit(const scene::Reflection& r, Surface surface = Surface::Solid)
    {
        const std::uint8_t stage = r.stage == "vertex" ? Stage_Vertex : Stage_Fragment;
        const auto find = [&](std::uint32_t group, std::uint32_t binding, std::uint32_t size, auto&& fits) {
            for (const LayoutEntry& e : layoutEntries(group, surface))
                if (e.binding == binding)
                    return (e.stages & stage) != 0 && fits(e.slot) && size <= e.minSize;
            return false;
        };
        for (const scene::ReflectedBlock& b : r.blocks)
            if (!find(b.group, b.binding, b.size, [](Slot s) { return s == Slot::Uniform; }))
                return "the block at " + std::to_string(b.group) + "." + std::to_string(b.binding);
        for (const scene::ReflectedTexture& t : r.textures)
            if (t.dim != scene::TextureDim::D2
                || !find(t.group, t.binding, 0, [&](Slot s) {
                       return s == Slot::Texture ? t.sample == scene::TextureSample::Float
                                                 : s == Slot::DepthTexture && t.sample == scene::TextureSample::Depth;
                   }))
                return t.name;
        for (const scene::ReflectedSampler& s : r.samplers)
            if (s.nonFiltering || !find(s.group, s.binding, 0, [&](Slot x) {
                    return x == (s.comparison ? Slot::CompareSampler : Slot::Sampler);
                }))
                return s.name;
        if (!r.storageTextures.empty() || r.writesClipDistances)
            return "a storage texture or a clip plane";
        return {};
    }
    // Which of the material's maps a fragment module reads (bit n: map n of its surface).
    inline std::uint32_t mapsRead(const scene::Reflection& r, Surface surface = Surface::Solid)
    {
        std::uint32_t out = 0;
        for (const scene::ReflectedTexture& t : r.textures)
            for (std::uint32_t m = 0; m < mapCount(surface); ++m)
                if (t.group == Bind_Material && t.binding == mapTexture(m))
                    out |= 1u << m;
        return out;
    }

    // ---- fixed-function state ---------------------------------------------------------------------------------------------------
    // MaterialDesc::state: all of a solid surface's GL state that a pipeline depends on, in one number. 0 stays free for "never set".
    // nullopt: not solid, or something this path does not draw.
    inline std::optional<std::uint64_t> packState(const scene::GlDrawState& gl)
    {
        using namespace OmwWgpu;
        if (gl.blend || !gl.depthTest || !gl.depthWrite || gl.depthNear != 0.f || gl.depthFar != 1.f)
            return std::nullopt;
        if (gl.cull && gl.cullFace != Gl::BACK && gl.cullFace != Gl::FRONT)
            return std::nullopt; // both: GL draws nothing
        if (gl.frontFace != Gl::CCW && gl.frontFace != Gl::CW)
            return std::nullopt;
        constexpr std::uint32_t kNever = 0x0200; // GL_NEVER ... GL_ALWAYS are 0x0200 to 0x0207
        if (gl.depthFunc < kNever || gl.depthFunc > kNever + 7)
            return std::nullopt;
        std::uint64_t s = 1ull << 63;
        s |= std::uint64_t(gl.cull) | std::uint64_t(gl.cull && gl.cullFace == Gl::FRONT) << 1 | std::uint64_t(gl.frontFace == Gl::CW) << 2;
        s |= std::uint64_t(gl.depthFunc - kNever) << 3 | std::uint64_t(gl.alphaToCoverage) << 6;
        for (int i = 0; i < 4; ++i)
            s |= std::uint64_t(gl.colorMask[i]) << (7 + i);
        if (gl.polygonOffset && (gl.offsetFactor != 0.f || gl.offsetUnits != 0.f))
        {
            // As the pipeline takes them: whole units, any factor.
            if (!std::isfinite(gl.offsetFactor) || !(std::abs(gl.offsetUnits) < 2047.f))
                return std::nullopt;
            std::uint32_t factor;
            std::memcpy(&factor, &gl.offsetFactor, 4);
            s |= 1ull << 11 | std::uint64_t(static_cast<std::uint32_t>(std::lround(gl.offsetUnits) + 2048)) << 12
                | std::uint64_t(factor) << 24;
        }
        return s; // bits 56 to 62 stay 0: the ground's (gen_ground.hpp) and the cut-outs' (gen_cutout.hpp)
    }
    // A pass of the ground: solid but for its blend, which is one of the two that terrain/material.cpp sets.
    inline std::optional<std::uint64_t> packGroundState(scene::GlDrawState gl)
    {
        using namespace OmwWgpu;
        std::uint64_t blend = 0;
        if (gl.blend)
        {
            if (gl.eqRGB != Gl::FUNC_ADD || gl.eqAlpha != Gl::FUNC_ADD || gl.srcRGB != Gl::SRC_ALPHA || gl.srcAlpha != Gl::SRC_ALPHA
                || gl.dstRGB != gl.dstAlpha || (gl.dstRGB != Gl::ZERO && gl.dstRGB != Gl::ONE))
                return std::nullopt;
            blend = gl.dstRGB == Gl::ONE ? kStateBlendAdd : kStateBlendFirst;
            gl.blend = false;
        }
        const std::optional<std::uint64_t> s = packState(gl);
        return s ? std::optional<std::uint64_t>(*s | blend | kStateGround) : std::nullopt;
    }
    inline bool testsEqualDepth(std::uint64_t s) { return 0x0200 + static_cast<std::uint32_t>(s >> 3 & 7) == scene::Gl::EQUAL; }
    // The GL state it was made of, but for what does not count (an offset or a culled side while they are switched off).
    inline scene::GlDrawState unpackState(std::uint64_t s)
    {
        using namespace OmwWgpu;
        GlDrawState gl;
        gl.depthTest = gl.depthWrite = true;
        gl.cull = s & 1;
        gl.cullFace = s >> 1 & 1 ? Gl::FRONT : Gl::BACK;
        gl.frontFace = s >> 2 & 1 ? Gl::CW : Gl::CCW;
        gl.depthFunc = 0x0200 + static_cast<std::uint32_t>(s >> 3 & 7);
        gl.alphaToCoverage = s >> 6 & 1;
        for (int i = 0; i < 4; ++i)
            gl.colorMask[i] = s >> (7 + i) & 1;
        if (s >> 11 & 1)
        {
            gl.polygonOffset = true;
            gl.offsetUnits = static_cast<float>(static_cast<int>(s >> 12 & 0xfff) - 2048);
            const std::uint32_t factor = static_cast<std::uint32_t>(s >> 24 & 0xffffffffu);
            std::memcpy(&gl.offsetFactor, &factor, 4);
        }
        if (s & (kStateBlendFirst | kStateBlendAdd))
        {
            gl.blend = true;
            gl.srcRGB = gl.srcAlpha = Gl::SRC_ALPHA;
            gl.dstRGB = gl.dstAlpha = s & kStateBlendAdd ? Gl::ONE : Gl::ZERO;
        }
        return gl;
    }

    // SamplerDesc::key() read back: a material keeps the number, the card's sampler is made from the description.
    inline scene::SamplerDesc samplerOfKey(std::uint32_t key)
    {
        scene::SamplerDesc s;
        s.u = static_cast<scene::AddressMode>(key & 3);
        s.v = static_cast<scene::AddressMode>(key >> 2 & 3);
        s.w = static_cast<scene::AddressMode>(key >> 4 & 3);
        s.mag = static_cast<scene::FilterMode>(key >> 6 & 1);
        s.min = static_cast<scene::FilterMode>(key >> 7 & 1);
        s.mip = static_cast<scene::FilterMode>(key >> 8 & 1);
        s.mipmapped = key >> 9 & 1;
        s.maxAnisotropy = static_cast<std::uint16_t>(key >> 16);
        return s;
    }

    // ---- vertex buffers -------------------------------------------------------------------------------------------------------------
    // Slots 0 to 2 as the old path has them (per vertex, one for the whole mesh, one constant). Its slot for instances is free:
    // instanced shapes are never claimed. The group's number goes there.
    constexpr std::uint8_t kGroupBuffer = scene::PerInstanceBuffer;
    using VertexSlots = std::vector<std::pair<scene::VertexSlot, std::uint32_t>>;

    // Scene::draw's choice for each input: the mesh's own array, else its one value for all vertices, else (0, 0, 0, 1). The group's
    // number is last. By location, as the pipeline key wants it.
    inline std::vector<scene::VertexAttributeDesc> attributesFor(const std::vector<scene::ReflectedVertexInput>& inputs,
        const VertexSlots& vertexSlots, const std::vector<scene::VertexAttributeDesc>& vertex, const VertexSlots& meshSlots,
        const std::vector<scene::VertexAttributeDesc>& mesh)
    {
        std::vector<scene::VertexAttributeDesc> out;
        for (const scene::ReflectedVertexInput& in : inputs)
        {
            scene::VertexAttributeDesc d;
            if (in.location == kGroupInput)
            {
                d.format = scene::VertexFormat::Uint32;
                d.buffer = kGroupBuffer;
                d.stride = 4;
            }
            else
            {
                const auto find = [&](const VertexSlots& slots, const std::vector<scene::VertexAttributeDesc>& from) {
                    const bool indexed = in.slot == scene::VertexSlot::TexCoord || in.slot == scene::VertexSlot::Attrib;
                    for (std::size_t i = 0; i < slots.size() && i < from.size(); ++i)
                        if (slots[i].first == in.slot && (!indexed || slots[i].second == in.index))
                        {
                            d = from[i];
                            return true;
                        }
                    return false;
                };
                if (!find(vertexSlots, vertex) && !find(meshSlots, mesh))
                {
                    d.format = scene::VertexFormat::Float32x4;
                    d.buffer = scene::ConstantBuffer;
                    d.stride = 16;
                }
            }
            d.location = in.location;
            out.push_back(d);
        }
        std::sort(out.begin(), out.end(), [](const auto& a, const auto& b) { return a.location < b.location; });
        return out;
    }
}
