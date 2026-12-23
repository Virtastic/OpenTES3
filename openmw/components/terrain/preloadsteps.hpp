// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef COMPONENTS_TERRAIN_PRELOADSTEPS_H
#define COMPONENTS_TERRAIN_PRELOADSTEPS_H

#include <chrono>
#include <cstddef>

namespace Terrain
{
    /// Work through `count` pieces a few at a time: at least one a call, and no new one after `ms` milliseconds.
    /// No engine headers: server/test/terrainsteps.test.ts compiles this file.
    class PreloadSteps
    {
    public:
        /// False when there is more to do. `load(i)` is called once for every i, in order.
        template <class Load, class Clock = std::chrono::steady_clock>
        bool run(std::size_t count, double ms, Load&& load, Clock = {})
        {
            const auto start = Clock::now();
            while (mNext < count)
            {
                load(mNext++);
                if (std::chrono::duration<double, std::milli>(Clock::now() - start).count() >= ms)
                    break;
            }
            return mNext >= count;
        }

        bool begun() const { return mNext != 0; }

    private:
        std::size_t mNext = 0;
    };
}

#endif
