// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, the ground (OT3-2602; docs/webgpu-engine/material.md, "The ground"): what a pass of today's
// terrain has that a solid surface has not. Off unless the page was opened with ?wgen=1&wgenground=1.
//
// A piece of ground is a group like any other. Its parts are the passes of its TerrainDrawable, all with the same mesh: the first
// is drawn where the depth is less or equal, the others add their light where it is equal. They are recorded in that order, and a
// piece goes to the new path with all of its passes or with none.
//
// Pure: no OSG, no webgpu.h, C++17. Included by gen_material.hpp. Host test: test/gen_ground_test.cpp.
#pragma once

#include "gen_cutout.hpp"

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string_view>
#include <vector>

namespace omw::gen
{
    // What a material is drawn as. The ground has a layout of bind group 1 of its own, and one bundle never mixes it with the others';
    // a cut-out has the solid one.
    enum class Surface : std::uint8_t
    {
        Solid,
        Ground,
        CutOut, // gen_cutout.hpp
    };
    constexpr std::size_t kSurfaces = 3;

    // ---- the block: these stand behind GpuMaterial's 160 bytes, for the ground's shaders only -----------------------------------
    struct GpuGroundMore
    {
        float textureMatrix0[16]; // columns, as the uniform has them
        float textureMatrix1[16];
        float layerGrain[4];
    };
    static_assert(sizeof(GpuGroundMore) == 144 && offsetof(GpuGroundMore, layerGrain) == 128);

    struct GroundMember
    {
        std::string_view name; // today's uniform
        std::uint32_t offset, count; // in GpuGroundMore, in floats
        bool needed; // without it the piece stays old; else the shader reads 0, as GL gives it
    };
    constexpr GroundMember kGroundMembers[] = {
        { "osg_TextureMatrix0", offsetof(GpuGroundMore, textureMatrix0), 16, true },
        { "osg_TextureMatrix1", offsetof(GpuGroundMore, textureMatrix1), 16, true },
        { "layerGrain", offsetof(GpuGroundMore, layerGrain), 4, false },
    };
    // The members of GpuMaterial that a shader of the ground may read. gen-ground.mjs refuses a module that reads another one.
    struct GroundBase
    {
        std::string_view name;
        bool needed;
    };
    constexpr GroundBase kGroundBase[] = {
        // Nobody sets these five on the ground: its programs are its own, so today's path too reads the 0 of a uniform never set.
        { "osg_FrontMaterial_emission", false },
        { "osg_FrontMaterial_ambient", false },
        { "osg_FrontMaterial_diffuse", false },
        { "osg_FrontMaterial_specular", false },
        { "osg_FrontMaterial_shininess", false },
        { "colorMode", true },
        { "matF0", false }, // SceneUtil's defaults when nobody sets them
        { "matParams", false },
        { "selfGrain", false },
        { "whiteWater", false }, // in the shared lighting code; no ground is falling water: 0
    };
    inline const GroundBase* groundBase(std::string_view name)
    {
        for (const GroundBase& b : kGroundBase)
            if (b.name == name)
                return &b;
        return nullptr;
    }
    inline bool setGroundMember(GpuGroundMore& to, std::string_view name, const float* values, std::uint32_t count)
    {
        for (const GroundMember& m : kGroundMembers)
            if (m.name == name)
            {
                if (m.count != count)
                    return false;
                std::memcpy(reinterpret_cast<unsigned char*>(&to) + m.offset, values, count * 4);
                return true;
            }
        return false;
    }

    // ---- the maps, bind group 1: texture at 1 + 2n, sampler at 2 + 2n -------------------------------------------------------------
    constexpr std::uint32_t kGroundMaps = 9; // with the 3 of the pass: 12 of the 16 a stage may have
    constexpr std::string_view kGroundMapNames[kGroundMaps] = { "diffuseMap", "normalMap", "blendMap", "diffuseMap1", "blendMap1",
        "diffuseMap2", "blendMap2", "diffuseMap3", "blendMap3" };

    // ---- the state: bits that packState() leaves free (MaterialDesc::state) -----------------------------------------------------------
    constexpr std::uint64_t kStateBlendFirst = 1ull << 56; // SRC_ALPHA, ZERO
    constexpr std::uint64_t kStateBlendAdd = 1ull << 57; // SRC_ALPHA, ONE
    constexpr std::uint64_t kStateGround = 1ull << 62;
    static_assert(((kStateBlendFirst | kStateBlendAdd | kStateGround) & (kStateTest | kStateCutOut)) == 0);
    constexpr Surface surfaceOf(std::uint64_t state)
    {
        return state & kStateGround ? Surface::Ground : state & kStateCutOut ? Surface::CutOut : Surface::Solid;
    }

    // Do these passes, in this order, make one piece of ground? The first lays down depth and colour, each later one adds where the
    // depth is the first one's. Anything else (a mod's, another version's) would need another order or another pass: it stays old.
    // `equal`: does this state test for equal depth? (gen_pack.hpp has the bits.)
    template <class Equal>
    bool goodPasses(const std::vector<std::uint64_t>& states, Equal&& equal)
    {
        for (std::size_t i = 0; i < states.size(); ++i)
        {
            const std::uint64_t s = states[i];
            if (surfaceOf(s) != Surface::Ground)
                return false;
            const bool add = s & kStateBlendAdd;
            if (add != (i != 0) || equal(s) != (i != 0) || (i != 0 && (s & kStateBlendFirst)))
                return false;
        }
        return !states.empty();
    }
}
