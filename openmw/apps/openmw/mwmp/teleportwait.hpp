// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_TELEPORTWAIT_H
#define OPENMW_MWMP_TELEPORTWAIT_H

namespace MWMP
{
    /// OT3-3272: Recall and the two Interventions wait two frames in the browser, as a bought trip does (OT3-3175,
    /// mwgui/tripdelay.hpp): the load holds the page, so its loading screen must be on the display before. The effect asks
    /// every frame, before anything of it is done, and it alone keeps the wait going: dispelled, another game loaded or a menu
    /// opened, it does not ask, nobody travels, and the next one that asks begins from the start. (The dead are sorted out
    /// where it is asked: their effects go on for a while.)
    /// No engine here: server/test/spellscreen3272.test.ts compiles this file.
    class TeleportWait
    {
    public:
        static constexpr unsigned sFrames = 2;

        enum class Answer
        {
            Raise, ///< the first time: raise the screen, and ask again next frame
            Wait,
            Go,
        };

        /// Once a frame, before the spells are looked at.
        void frame() { ++mNow; }

        /// Two such effects in one spell ask in the same frames and go in the same one, as they always did.
        Answer ask()
        {
            const bool goesOn = mAsked && mNow - mLast <= 1 && mNow - mStart <= sFrames;
            mAsked = true;
            mLast = mNow;
            if (!goesOn)
            {
                mStart = mNow;
                return Answer::Raise;
            }
            return mNow - mStart < sFrames ? Answer::Wait : Answer::Go;
        }

    private:
        unsigned mNow = 0;
        unsigned mStart = 0;
        unsigned mLast = 0;
        bool mAsked = false;
    };

    inline TeleportWait& teleportWait()
    {
        static TeleportWait sWait;
        return sWait;
    }
}

#endif
