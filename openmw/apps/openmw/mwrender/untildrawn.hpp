// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1526: when a camera that draws one picture may be switched off. No OSG, no GL: compiled and run by
// server/test/localmaponce.test.ts.
#ifndef OPENTES3_MWRENDER_UNTILDRAWN_H
#define OPENTES3_MWRENDER_UNTILDRAWN_H

#include <atomic>

namespace MWRender
{
    class UntilDrawn
    {
    public:
        // Pictures that lack something, before it is given up: twenty seconds at 60 a second.
        static constexpr int sMostAgain = 1200;

        /// The camera's draws have been made. Not called in a frame that does not reach the camera (a loading screen,
        /// a hidden tab), so such a frame counts for nothing and costs nothing.
        void onDraw() { mDrawn = true; }

        /// Once a frame, before it is drawn. True: the picture is there, the camera can go off.
        /// `lacks`: what was drawn last is not whole, or went elsewhere than where it is looked at.
        bool done(bool lacks) { return mDrawn.exchange(false) && (!lacks || ++mAgain > sMostAgain); }

    private:
        std::atomic<bool> mDrawn{ false };
        int mAgain = 0;
    };
}

#endif
