// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_MISC_NOTANUMBER_H
#define OPENMW_COMPONENTS_MISC_NOTANUMBER_H

// Finding 1398 (OT3-2601): one value that is not a number in a view froze the page for good. Every object of
// every frame was reported on the console, and a terrain tile is "right here" for an eye that is nowhere, so
// the whole island was built in one frame. These are the shared rules: what may be used as a coordinate, and
// how often a refusal, or a flood of anybody's, is told. No OSG here: a host test drives it.

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <functional>
#include <map>
#include <mutex>
#include <string>
#include <string_view>

namespace Misc
{
    /// Finite, and small enough that its square still is in a float (a sphere's radius is made of squares).
    /// The world is some 400,000 units across.
    inline bool usable(double v)
    {
        return std::isfinite(v) && std::abs(v) < 1e15;
    }

    /// The new value, or else the one before, or else none at all: what a value blended into itself needs, or
    /// one bad frame would last for good.
    inline float usableOr(float v, float before)
    {
        return usable(v) ? v : usable(before) ? before : 0.f;
    }

    template <class Vec3>
    bool usable3(const Vec3& v)
    {
        return usable(v.x()) && usable(v.y()) && usable(v.z());
    }

    template <class Matrix>
    bool usableMatrix(const Matrix& m)
    {
        for (int i = 0; i < 4; ++i)
            for (int j = 0; j < 4; ++j)
                if (!usable(m(i, j)))
                    return false;
        return true;
    }

    inline double steadySeconds()
    {
        return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
    }

    /// Whether to say something now that may be true in every frame: the first time, then once in a minute at
    /// most. Physics workers ask it too.
    class SayRarely
    {
    public:
        /// @param now seconds, any steady clock
        bool due(double now)
        {
            mCount.fetch_add(1, std::memory_order_relaxed);
            double last = mLast.load(std::memory_order_relaxed);
            if (now >= last && now - last < sSeconds)
                return false;
            return mLast.compare_exchange_strong(last, now, std::memory_order_relaxed);
        }

        /// How often it was asked, the refusals that were not told included.
        std::uint64_t count() const { return mCount.load(std::memory_order_relaxed); }

        static constexpr double sSeconds = 60.0;

    private:
        std::atomic<double> mLast{ -1e9 };
        std::atomic<std::uint64_t> mCount{ 0 };
    };

    /// SayRarely for each of a few names (cameras), so that one does not hide the other.
    class SayRarelyEach
    {
    public:
        bool due(std::string_view name, double now)
        {
            const std::lock_guard<std::mutex> lock(mMutex);
            auto it = mSay.find(name);
            if (it == mSay.end())
                it = mSay.try_emplace(std::string(name)).first;
            return it->second.due(now);
        }

    private:
        std::mutex mMutex;
        std::map<std::string, SayRarely, std::less<>> mSay;
    };

    /// Which camera the thread is walking the scene for. OSG's "detected NaN" does not say it, and that hid where
    /// the floods of finding 1398 came from. The name must outlive the scope.
    class CullingFor
    {
    public:
        explicit CullingFor(std::string_view camera)
            : mBefore(sCamera)
        {
            sCamera = camera.empty() ? std::string_view("a camera without a name") : camera;
        }
        ~CullingFor() { sCamera = mBefore; }
        CullingFor(const CullingFor&) = delete;
        CullingFor& operator=(const CullingFor&) = delete;

        static std::string_view camera() { return sCamera; }

    private:
        std::string_view mBefore;
        static inline thread_local std::string_view sCamera = "the main view";
    };

    /// A cap on lines from a source that can speak for every object in every frame. The eight lines for one object
    /// took the page 1 to 7 ms in the floods of finding 1398: a few thousand objects are a frame of many seconds.
    class LineBudget
    {
    public:
        enum class Verdict
        {
            Say,
            SayAndClose, ///< the last line of this window: say as well that the rest is dropped
            Drop,
        };

        Verdict ask(double now)
        {
            if (now - mStart >= sSeconds || now < mStart)
            {
                mStart = now;
                mSaid = 0;
            }
            if (mSaid >= sLines)
            {
                ++mDropped;
                return Verdict::Drop;
            }
            return ++mSaid == sLines ? Verdict::SayAndClose : Verdict::Say;
        }

        /// Lines dropped since the last call.
        std::uint64_t takeDropped()
        {
            const std::uint64_t n = mDropped;
            mDropped = 0;
            return n;
        }

        static constexpr double sSeconds = 10.0;
        static constexpr unsigned sLines = 200;

    private:
        double mStart = -1e9;
        unsigned mSaid = 0;
        std::uint64_t mDropped = 0;
    };
}

#endif
