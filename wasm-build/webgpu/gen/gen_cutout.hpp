// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, cut-outs (OT3-2589, OT3-2592; docs/webgpu-engine/material.md, "Cut-outs"): leaves, fences and
// other surfaces with an alpha test and no blending. Off unless the page was opened with ?wgen=1&wgencut=1.
//
// They are drawn as a solid surface is: the same block, maps, layouts and depth. The test itself stands in the shader (discard), so
// what differs is the shader, and that its texture's alpha counts wherever only depth is drawn.
//
// Pure: no OSG, no webgpu.h, C++17. Host test: test/gen_cutout_test.cpp.
#pragma once

#include <atomic>
#include <cstdint>
#include <optional>

namespace omw::gen
{
    // Set once, before the first chunk is made; read by the threads that make chunks.
    inline std::atomic<bool> gCutouts{ false };
    inline void takeCutouts(bool yes) { gCutouts.store(yes, std::memory_order_relaxed); }
    inline bool cutoutsTaken() { return gCutouts.load(std::memory_order_relaxed); }

    // MaterialDesc::state, bits that packState() leaves free: which comparison passes (GL_NEVER ... GL_ALWAYS are 0x0200 to 0x0207;
    // the value it compares with is GpuMaterial::alphaRef), and that it is a cut-out at all.
    constexpr int kStateTestShift = 58;
    constexpr std::uint64_t kStateTest = 7ull << kStateTestShift;
    constexpr std::uint64_t kStateCutOut = 1ull << 61;
    constexpr std::uint32_t kTestNever = 0x0200, kTestAlways = 0x0207;

    // `solid`: packState() of the rest of its state. nullopt: no comparison that a cut-out has.
    constexpr std::optional<std::uint64_t> cutOutState(std::uint64_t solid, std::uint32_t test)
    {
        if (test < kTestNever || test >= kTestAlways)
            return std::nullopt;
        return solid | kStateCutOut | std::uint64_t(test - kTestNever) << kStateTestShift;
    }
    constexpr std::uint32_t testOf(std::uint64_t state)
    {
        return state & kStateCutOut ? kTestNever + static_cast<std::uint32_t>((state & kStateTest) >> kStateTestShift) : kTestAlways;
    }
}
