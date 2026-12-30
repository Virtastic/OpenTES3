// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_TESTSTILL_H
#define OPENMW_COMPONENTS_SCENEUTIL_TESTSTILL_H

// OT3-1193: a sky and a water that are the same picture in every run, for the pairs that compare WebGPU with WebGL2
// (s1000, s1001). Rain falls by chance, waves and rings follow the clock, lightning strikes when it likes: two such
// pictures differ by a fifth, and a fault of one renderer hides in that. While held, the clock of the picture goes
// kFrames equal steps from a new rain, a flat ring map and one fixed time for the waves, and then stands.
// Test builds only (omw_debug_still, engine.cpp). No OSG and no GL here: server/test/teststill1193.test.ts runs it.

#ifdef OMW_TEST_HOOKS

#include <algorithm>
#include <cmath>
#include <cstdlib>

namespace SceneUtil::TestStill
{
    /// Seconds a step, a power of two: a difference of two times is then the same number in every run.
    constexpr double kStep = 1.0 / 32.0;
    /// Three seconds: a drop lives for one.
    constexpr int kFrames = 96;
    /// The last steps leave the water alone, so that the rings are seen running out.
    constexpr int kWakeFrames = kFrames - 8;
    /// Where the waves begin (osg_SimulationTime in the shaders).
    constexpr double kShaderTime = 1024.0;
    /// Where the clouds stand, of the 4 a turn has.
    constexpr float kCloudTimer = 1.f;

    struct Spot
    {
        float mX;
        float mY;
    };

    class Clock
    {
    public:
        /// The hold begins, or ends, with the next frame.
        void ask(bool on)
        {
            if (on == mHeld)
                return;
            mHeld = on;
            if (on)
            {
                ++mRun;
                mFrame = 0;
            }
            else
                mReleased = true;
        }

        /// Once a frame. \param now the game's time \return the picture's; it never goes back when a hold begins or ends
        double frame(double now)
        {
            if (mHeld)
            {
                if (mFrame == 0)
                    mBase = std::ceil(std::max(mLast, now + mOffset) / kStep) * kStep; // mLast: held anew before a frame ran
                mFrame = std::min(mFrame + 1, kFrames);
                return mLast = mBase + mFrame * kStep;
            }
            if (mReleased)
            {
                mReleased = false;
                mOffset = mLast - now;
                return mLast;
            }
            return mLast = now + mOffset;
        }

        bool held() const { return mHeld && mFrame > 0; }

        /// 0: not held; 1: on its way; 2: nothing moves any more
        int state() const { return !mHeld ? 0 : mFrame < kFrames ? 1 : 2; }

        /// Which hold this is, counted from 1: who sees a new number begins anew.
        int run() const { return mRun; }

        double shaderTime() const { return kShaderTime + mFrame * kStep; }

        /// Before this frame's drops are placed: osgParticle places them by std::rand.
        void seedDrops() const
        {
            if (held())
                std::srand(1193u + 7919u * static_cast<unsigned>(mFrame));
        }

        /// What stirs the water in this frame: something on its way round the player, about 90 units off.
        bool wake(Spot& spot) const
        {
            if (!held() || mFrame > kWakeFrames)
                return false;
            const float angle = 0.125f * static_cast<float>(mFrame);
            spot = { 90.f * std::cos(angle), 90.f * std::sin(angle) };
            return true;
        }

    private:
        bool mHeld = false;
        bool mReleased = false;
        int mRun = 0;
        int mFrame = 0;
        double mBase = 0.0;
        double mOffset = 0.0;
        double mLast = 0.0;
    };

    inline Clock& clock()
    {
        static Clock sClock;
        return sClock;
    }
}

#endif

#endif
