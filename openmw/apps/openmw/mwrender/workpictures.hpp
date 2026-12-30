// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-3639: full-screen pictures the web build does not need. Pure C++ (server/test/onetargetset3639.test.ts compiles it).
#ifndef OPENMW_MWRENDER_WORKPICTURES_H
#define OPENMW_MWRENDER_WORKPICTURES_H

#include <cstddef>
#include <cstdlib>
#include <utility>

namespace MWRender::WorkPictures
{
    /// One set of the scene's targets instead of one for even and one for odd frames. The second is for a drawing thread that
    /// is still busy with the last frame; the web draws a frame to its end before the next begins (engine.cpp: SingleThreaded).
    /// ?oneset=0 gives the two back.
    inline bool oneSet()
    {
#ifdef __EMSCRIPTEN__
        static const bool one = std::getenv("OPENMW_TWO_SETS") == nullptr;
        return one;
#else
        return false;
#endif
    }

    /// A work picture is made when a pass first draws into it, not all three at the start. ?lazywork=0 makes all three.
    inline bool onDemand()
    {
#ifdef __EMSCRIPTEN__
        static const bool lazy = std::getenv("OPENMW_ALL_WORK_PICTURES") == nullptr;
        return lazy;
#else
        return false;
#endif
    }

    constexpr unsigned sAll = 7;

    /// Which of PingPongCanvas's three work pictures (bit 0, 1, 2) this frame's passes draw into: the choice of its drawing
    /// loop, made before it. passes(t): how many technique t has; own(t, p): the pass has a target of its own;
    /// resolves(t, p): it is the technique's last without one, which in the last technique draws the canvas.
    template <class Passes, class Own, class Resolves>
    unsigned needed(std::size_t techniques, const Passes& passes, const Own& own, const Resolves& resolves)
    {
        constexpr int others[3][2] = { { 1, 2 }, { 0, 2 }, { 0, 1 } };
        int next[2] = { others[0][0], others[0][1] };
        unsigned out = 0;
        for (std::size_t t = 0; t < techniques; ++t)
            for (std::size_t p = 0, n = passes(t); p < n; ++p)
            {
                if (own(t, p) || (t + 1 == techniques && resolves(t, p)))
                    continue;
                const int into = next[0];
                out |= 1u << into;
                if (p + 1 == n)
                {
                    next[0] = others[into][0];
                    next[1] = others[into][1];
                }
                else
                    std::swap(next[0], next[1]);
            }
        return out;
    }
}

#endif
