// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part world: which shapes the new path may take (OT3-2592): solid ones, and with ?wgencut=1 cut-outs.
//
// Claiming is a list of what is allowed. Whoever reads a node says what it found; a trait that is not on the list, or
// a node nobody read, stays on the old path. A subtree goes whole or not at all: of a merged paging chunk the shapes
// that qualify are gathered under one child first, a live object with one bad shape stays old.
// Pure: no OSG, no webgpu.h. Host test: test/gen_world_test.cpp.
#pragma once

#include "gen_cutout.hpp"
#include "gen_types.hpp"

#include <cmath>

namespace omw::gen
{
    enum Trait : std::uint32_t
    {
        Trait_NotRead = 1u << 0, // the default of Source::traits: forgetting to fill it in claims nothing
        Trait_Blend = 1u << 1,
        Trait_AlphaTest = 1u << 2,
        Trait_ExtraMap = 1u << 3, // dark, glow or environment map
        Trait_Controller = 1u << 4, // any NIF controller, any update or cull callback nobody knows
        Trait_Billboard = 1u << 5,
        Trait_Deformed = 1u << 6, // skin or morph
        Trait_Particles = 1u << 7,
        Trait_Switch = 1u << 8, // day and night, herbalism, levels of detail
        Trait_InnerPlace = 1u << 9, // shapes with places of their own inside the object: a group has one matrix
        Trait_Glow = 1u << 10, // enchanted, or a spell's glow
        Trait_Faded = 1u << 11, // alpha below 1 set by the game
        Trait_UnknownState = 1u << 12, // a state attribute, define or uniform that is not on the reader's list
        Trait_UnknownNode = 1u << 13,
        Trait_TwoSided = 1u << 14,
        Trait_VertexColour = 1u << 15,
        Trait_NormalMap = 1u << 16,
    };
    constexpr std::uint32_t kAllowedStep1 = Trait_TwoSided | Trait_VertexColour | Trait_NormalMap;

    enum class Why : std::uint8_t
    {
        None, // offered to the new path
        Traits, // not solid, or something the reader does not know
        NoShape, // no part, a part without vertices or indices, empty bounds
        NoMaterial,
        BadPlace, // not a number
        Refused, // Readiness::Never
        // told by a hook, or found by the check
        Changed, // an effect, a glow, a fade, an animation, a new root, a rebuild of shaders
        ChunkMoved, // a chunk has no moves
        CheckGone,
        CheckMask,
        CheckParent,
        CheckState,
        CheckPlace,
        Count,
    };

    // For a chunk: may this shape go under the claimed child?
    inline bool qualifies(std::uint32_t traits)
    {
        return (traits & ~(kAllowedStep1 | (cutoutsTaken() ? std::uint32_t(Trait_AlphaTest) : 0u))) == 0;
    }

    // `traits`: of all shapes and of every node down to them, or-ed.
    inline Why judge(const Group& g, std::uint32_t traits)
    {
        if (!qualifies(traits))
            return Why::Traits;
        if (g.parts.empty())
            return Why::NoShape;
        for (int i = 0; i < 3; ++i)
            if (!(g.bounds.min[i] <= g.bounds.max[i]))
                return Why::NoShape;
        if (!(g.sphere.r >= 0))
            return Why::NoShape;
        for (const Part& p : g.parts)
        {
            if (p.mesh.geometryId == 0 || p.mesh.primitiveId == 0)
                return Why::NoShape;
            if (p.material.slot == kNone)
                return Why::NoMaterial;
        }
        for (double v : g.origin)
            if (!std::isfinite(v))
                return Why::BadPlace;
        for (float v : g.rotationScale)
            if (!std::isfinite(v))
                return Why::BadPlace;
        return Why::None;
    }
}
