// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1822 (W5): a render target the GPU cannot allocate lowers the graphics instead of leaving an
// invalid texture that fails every frame. PURE part (no webgpu.h; host test
// test/wg_rtguard_test.cpp): what the caps mean here, and the ledger that decides what a failed
// creation and a failed frame count as. The error scopes are in wg_rtguard.cpp (wg_rtscope.hpp); the
// ladder itself is the page's (play/index.html omwRtChoose), because it knows the settings tier and
// remembers the step. Design: docs/graphics-overhaul/webgpu-rt-oom-stepdown.md.

#pragma once

#include <algorithm>
#include <cstdint>
#include <string_view>

namespace omw::wg::rtguard
{
    enum class Target : std::uint8_t
    {
        None, // not guarded
        Surface, // the canvas's swapchain texture
        Shadow,
        PostScene,
        PostMsaa,
        PostPingPong,
        OpaqueDepth,
        Water, // the reflection and refraction cameras' targets
        Rtt, // any other render texture
        Depth, // a depth buffer the scene owns for a camera
    };

    // The page's names (omwRtChoose, the rtOom= telemetry field).
    constexpr const char* targetName(Target t)
    {
        switch (t)
        {
            case Target::Surface:
                return "Surface";
            case Target::Shadow:
                return "Shadow";
            case Target::PostScene:
                return "PostScene";
            case Target::PostMsaa:
                return "PostMsaa";
            case Target::PostPingPong:
                return "PostPingPong";
            case Target::OpaqueDepth:
                return "OpaqueDepth";
            case Target::Water:
                return "Water";
            case Target::Rtt:
                return "Rtt";
            case Target::Depth:
                return "Depth";
            case Target::None:
                break;
        }
        return "None";
    }

    // Small render textures (terrain composite maps, icons, 1x1 dummies) are made all the time and are
    // never what runs out: only 1 MiB and up is worth a pair of error scopes.
    constexpr std::uint64_t kGuardMinBytes = std::uint64_t(1) << 20;
    constexpr bool guarded(Target t, std::uint64_t bytes)
    {
        if (t == Target::None)
            return false;
        return (t != Target::Rtt && t != Target::Depth && t != Target::Water) || bytes >= kGuardMinBytes;
    }

    // The bridge's part of a set of caps (bit k = rung Rk). The scene scale (R4, R7), the water
    // texture size (R5) and the screen effects (R6) go through the engine (omw_set_rt_caps), HDR (R8)
    // through the settings of the next boot.
    struct Caps
    {
        bool msaaOff = false; // R1
        bool shadowsHalved = false; // R2
        bool shadowsOff = false; // R9
    };
    constexpr Caps capsFor(int mask)
    {
        return Caps{ (mask & (1 << 1)) != 0, (mask & (1 << 2)) != 0, (mask & (1 << 9)) != 0 };
    }

    // The side of a cascade the engine renders at `resolution`. Off = one texel, cleared to "lit" and
    // never drawn into: the receivers' shaders stay as they are.
    constexpr int shadowResolution(int resolution, const Caps& c)
    {
        if (c.shadowsOff)
            return 1;
        return c.shadowsHalved ? std::max(1, resolution / 2) : resolution;
    }

    // The messages a browser gives for a canvas texture it could not make (Chrome, live 2026-12-20).
    inline bool isSurfaceFailure(std::string_view message)
    {
        return message.find("Could not create the swapchain texture") != std::string_view::npos;
    }

    // Creations are answered a few frames later, in order, between frames. A failure is a step down
    // only once per set of caps: what else fails of the same batch is made again under the new caps
    // and judged then. The frames recorded from a target's creation to its answer run in an error scope
    // of their own, and their errors are dropped when a creation did fail: they only say that the
    // poisoned texture is invalid, once per view, bind group and command buffer.
    class Ledger
    {
    public:
        enum class Outcome : std::uint8_t
        {
            Ok,
            Retry, // drop the target; it is made again under the caps already chosen
            Step, // drop it and ask the page for the next step
        };

        void start(int mask) { mMask = std::max(0, mask); }
        std::uint32_t created()
        {
            ++mPending;
            return mSteps;
        }
        Outcome settled(std::uint32_t ticket, bool failed)
        {
            if (mPending > 0)
                --mPending;
            if (!failed)
                return Outcome::Ok;
            ++mFailures;
            return mHalted || ticket != mSteps ? Outcome::Retry : Outcome::Step;
        }
        // The page's answer to a Step: the caps from now on, or -1 = it is leaving, draw nothing more.
        void stepped(int mask)
        {
            ++mSteps;
            if (mask < 0)
                mHalted = true;
            else
                mMask = mask;
        }
        int mask() const { return mMask; }
        Caps caps() const { return capsFor(mMask); }
        bool halted() const { return mHalted; }

        bool watchFrame() const { return mPending > 0; }
        std::uint32_t failures() const { return mFailures; }
        // A frame's own error, for a frame whose scope opened when failures() was `then`.
        bool consequence(std::uint32_t then) const { return mHalted || mFailures != then; }

    private:
        int mMask = 0;
        int mPending = 0;
        std::uint32_t mSteps = 0;
        std::uint32_t mFailures = 0;
        bool mHalted = false;
    };
}
