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
    // The frames that pass between a speed being carried out and the body standing where it led.
    inline int puppetLagFrames(unsigned physicsThreads)
    {
        return physicsThreads > 0 ? 1 : 0;
    }

    struct PuppetClock
    {
        int mLagFrames = 0;
    };

    // Written by the physics scheduler (main thread, when it is made), read by mp.puppetState (main thread).
    inline PuppetClock& puppetClock()
    {
        static PuppetClock sClock;
        return sClock;
    }
}

#endif
