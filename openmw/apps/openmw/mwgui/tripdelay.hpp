// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef MWGUI_TRIPDELAY_H
#define MWGUI_TRIPDELAY_H

namespace MWGui
{
    /// OT3-3175: how long a bought trip waits in the browser. The load holds the page, and the browser draws nothing new
    /// until it is over: the page's loading screen must be on the display before. The page hears of the trip in the frame
    /// of the click or in the next one, and the browser draws the screen at the end of that one: the trip goes in the
    /// second frame after the click. No GUI and no engine here: server/test/tripscreen.test.ts compiles this file.
    class TripDelay
    {
    public:
        static constexpr int sFrames = 2;

        bool waits() const { return mFrames >= 0; }
        void start() { mFrames = 0; }
        void stop() { mFrames = -1; }

        /// Once a frame, after the input (the click's own frame counts as the first call). True once: now.
        bool due()
        {
            if (!waits() || mFrames++ < sFrames)
                return false;
            stop();
            return true;
        }

    private:
        int mFrames = -1;
    };
}

#endif
