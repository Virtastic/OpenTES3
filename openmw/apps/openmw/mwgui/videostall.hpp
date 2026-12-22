// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWGUI_VIDEOSTALL_H
#define OPENMW_MWGUI_VIDEOSTALL_H

// The browser's movie failsafe: a decoder can say "still playing" and give no picture for ever (an A/V clock
// stall at the end of the stream), which would hold the last picture over a healthy game. No new picture for
// STALL_MS ends the movie.
//
// Finding 733: the count starts anew with every movie. It was one static for all of them: a movie clicked away
// before its first picture (a second click meant for the first logo) left "no picture yet" and its time behind,
// and the next one, minutes later (the opening of a new game), had "no picture yet" too and was ended on its
// first tick, unseen.
//
// Pure: compiled with the host c++ by server/test/videostall.test.ts.

#include <cstddef>
#include <optional>

namespace MWGui
{
    class VideoStall
    {
    public:
        static constexpr double STALL_MS = 10000.0;

        /** A movie begins. */
        void begin() { mSince.reset(); }

        /** `picture`: any number that changes with every picture shown (0 = none yet). True: end the movie. */
        bool stalled(std::size_t picture, double nowMs)
        {
            if (!mSince || picture != mPicture)
            {
                mPicture = picture;
                mSince = nowMs;
            }
            return nowMs - *mSince >= STALL_MS;
        }

    private:
        std::size_t mPicture = 0;
        std::optional<double> mSince;
    };
}

#endif
