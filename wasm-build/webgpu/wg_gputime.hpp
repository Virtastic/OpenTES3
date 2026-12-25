// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1893: how long the GPU works on a frame, on WebGPU. Every live WebGPU line said gpuMs=-, so no look's
// pixel cost could be judged on a player's integrated GPU. PURE part (no webgpu.h; host test
// test/wg_gputime_test.cpp); the query set and its readback are in wgpu_scene.cpp.
//
// One frame every kEveryMs is timed: each of its passes writes a timestamp when it begins and one when it ends
// (227 of 229 live WebGPU sessions of 2026-12-13..22 have the feature). The other frames carry nothing. The
// frame's time runs from the first pass's beginning to the last one's end, so the small passes that are not timed
// (depth resolve, mips, blit) are in it; the parts are the timed passes' own times, by what they draw.
//
// Browsers round a timestamp to 0.1 ms: a frame's time is good to +-0.1 ms, a mean of ten to a few hundredths.
//
// Without the feature: an estimate from above. The time from the submit to the queue's "done" callback holds the
// GPU's work, what was queued before it, and the wait until this thread runs the callback, so the smallest of the
// window is the nearest; and the GPU cannot spend more on a frame than the time between two frames.

#pragma once

#include <algorithm>
#include <cstdint>

namespace omw::wg::gputime
{
    enum class Part : std::uint8_t
    {
        Shadow,
        Before, // render textures before the scene: water, refraction, local map, terrain composites, the doll
        Scene,
        Post, // render textures after the scene: the effect chain
        Canvas, // the last pass: the image and the GUI
        Count
    };
    constexpr std::size_t kParts = static_cast<std::size_t>(Part::Count);

    constexpr Part partOf(bool shadow, bool canvas, bool sceneDone)
    {
        return shadow ? Part::Shadow : canvas ? Part::Canvas : sceneDone ? Part::Post : Part::Before;
    }

    struct FrameTime
    {
        bool valid = false;
        double ms = 0.0;
        double part[kParts] = {};
    };

    // `ticks`: begin and end of every pass, in nanoseconds. A pass whose pair makes no sense (a driver that
    // wrote nothing, or reset its clock) is left out; a frame with more than a quarter of those is not a reading.
    inline FrameTime read(const std::uint64_t* ticks, const Part* parts, std::uint32_t passes)
    {
        constexpr double kMaxMs = 2000.0; // the machine slept
        FrameTime out;
        std::uint64_t first = ~std::uint64_t(0), last = 0;
        std::uint32_t bad = 0;
        for (std::uint32_t i = 0; i < passes; ++i)
        {
            const std::uint64_t a = ticks[2 * i], b = ticks[2 * i + 1];
            if (a == 0 || b < a || b == ~std::uint64_t(0))
            {
                ++bad;
                continue;
            }
            first = std::min(first, a);
            last = std::max(last, b);
            out.part[static_cast<std::size_t>(parts[i])] += static_cast<double>(b - a) / 1e6;
        }
        if (passes == 0 || bad * 4 > passes)
            return FrameTime();
        out.ms = static_cast<double>(last - first) / 1e6;
        out.valid = out.ms <= kMaxMs;
        return out.valid ? out : FrameTime();
    }

    // Which frame is timed, and which queries its passes write. One timed frame is in flight at a time.
    class Sampler
    {
    public:
        static constexpr std::uint32_t kMaxPasses = 64;
        static constexpr double kEveryMs = 500.0;

        bool beginFrame(double nowMs)
        {
            mTiming = !mInFlight && nowMs >= mNextMs;
            if (mTiming)
            {
                mNextMs = nowMs + kEveryMs;
                mPasses = 0; // the frame in flight keeps its passes until it is mapped
                mTooMany = false;
            }
            return mTiming;
        }
        bool timing() const { return mTiming; }

        // The pass's first query (its end is the next one), or -1: not timed.
        int pass(Part part)
        {
            if (!mTiming)
                return -1;
            if (mPasses == kMaxPasses)
            {
                mTooMany = true; // the frame's end would be missing: endFrame drops it
                return -1;
            }
            mPart[mPasses] = part;
            return static_cast<int>(2 * mPasses++);
        }

        // The queries to resolve, or 0: nothing to read.
        std::uint32_t endFrame()
        {
            if (!mTiming) // finding 831: a frame between leaves the one in flight alone
                return 0;
            const bool any = mTiming && !mTooMany && mPasses > 0;
            mTiming = false;
            mInFlight = any;
            return any ? 2 * mPasses : 0;
        }

        // ticks: null when the readback failed.
        FrameTime mapped(const std::uint64_t* ticks)
        {
            mInFlight = false;
            return ticks ? read(ticks, mPart, mPasses) : FrameTime();
        }

    private:
        Part mPart[kMaxPasses] = {};
        std::uint32_t mPasses = 0;
        double mNextMs = 0.0;
        bool mTiming = false, mInFlight = false, mTooMany = false;
    };

    // One telemetry window (PerfWindow's 5 s).
    class Window
    {
    public:
        void add(const FrameTime& t)
        {
            if (!t.valid)
                return;
            ++mCount;
            mSum += t.ms;
            mMax = std::max(mMax, t.ms);
            for (std::size_t i = 0; i < kParts; ++i)
                mPart[i] += t.part[i];
        }
        void latency(double ms) { mLatency = mLatency < 0.0 ? ms : std::min(mLatency, ms); }

        std::uint32_t count() const { return mCount; }
        double ms() const { return mCount ? mSum / mCount : -1.0; }
        double maxMs() const { return mCount ? mMax : -1.0; }
        double part(Part p) const { return mCount ? mPart[static_cast<std::size_t>(p)] / mCount : -1.0; }
        // From above; `frames` drawn in `windowMs`. -1: no reading.
        double estimateMs(double windowMs, double frames) const
        {
            if (mLatency < 0.0 || frames <= 0.0)
                return -1.0;
            return std::min(mLatency, windowMs / frames);
        }
        void reset() { *this = Window(); }

    private:
        std::uint32_t mCount = 0;
        double mSum = 0.0, mMax = 0.0, mPart[kParts] = {}, mLatency = -1.0;
    };
}
