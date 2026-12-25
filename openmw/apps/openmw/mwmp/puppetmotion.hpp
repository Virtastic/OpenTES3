// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_PUPPETMOTION_HPP
#define OPENMW_MWMP_PUPPETMOTION_HPP

// OT3-1063 finding 1405: WHAT A PUPPET'S STEERING MUST KNOW OF THE ENGINE THAT CARRIES IT OUT.
//
// puppet.lua measures how far a copy is from where its NPC is and orders a speed. With physics on a
// thread of its own (mtphysics.cpp, async num threads >= 1: every browser client) the step a frame
// starts is shown by the NEXT frame, so the script that measures again in between sees a body that has
// not moved yet and orders the same way a second time. At 60 fps that is a sixth of the gap; at 10 fps
// two thirds: the copy ran past its place and walked back, at every stop and corner.
namespace MWMP
{
    // MEASURED, not read off a setting: the physics counts the orders it takes in, one lot a frame, and which lot the
    // bodies it has just moved were showing. Whatever makes it run in the same frame (no thread, a fallback, another
    // browser) shows here by itself.
    class PuppetClock
    {
    public:
        void ordersTaken() { ++mTaken; }
        void bodiesMoved() { mShown = mTaken; }
        // At the end of the frame's physics. True when the lag is not what it was.
        bool settle()
        {
            const int lag = static_cast<int>(mTaken - mShown);
            const bool changed = lag != mLagFrames;
            mLagFrames = lag;
            return changed;
        }
        // The frames between a speed being carried out and the body standing where it led; 0 before any physics.
        int lagFrames() const { return mLagFrames < 0 ? 0 : mLagFrames; }

    private:
        unsigned mTaken = 0;
        unsigned mShown = 0;
        int mLagFrames = -1;
    };

    // Written by the physics scheduler, read by mp.puppetState, both on the main thread.
    inline PuppetClock& puppetClock()
    {
        static PuppetClock sClock;
        return sClock;
    }
}

#endif
