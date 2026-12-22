// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Finding 824: what the GPU was doing when the device was lost. "DXGI_ERROR_DEVICE_HUNG" does not say
// whether one frame ran past the driver's time limit or the GPU failed at once, nor what the frame held.
// One submit at a time is watched (wgpuQueueOnSubmittedWorkDone), so this costs one callback every few
// frames. Pure, no webgpu.h (test/wg_losttrail_test.cpp).
// Finding 1319: the same watch tells the page of a GPU that hangs and never reports a loss: the frame it still
// waits for (stuckFrame) and whether pipelines were made before it (stuckPipelines), which a driver may build for
// many seconds. The page counts the time (play/index.html gpuWatch): it knows when it was hidden or asleep.
#pragma once

#include <cstdint>
#include <cstdio>
#include <string>

namespace omw::wg::lost
{
    struct FrameWork
    {
        std::uint64_t frame = 0;
        double sentMs = 0.0;
        std::uint64_t draws = 0, passes = 0, newPipelines = 0;
    };

    class Trail
    {
    public:
        // After a frame's submit. True: watch this one, and call finished() when its work is done.
        bool submitted(const FrameWork& w)
        {
            mPipelines += w.newPipelines;
            if (mWaiting && !mGaveUp)
            {
                ++mBehind;
                return false;
            }
            mWaiting = true;
            mGaveUp = false;
            mBehind = 0;
            mWatched = w;
            mWatchedPipelines = mPipelines;
            mPipelines = 0;
            return true;
        }

        void finished(double nowMs)
        {
            if (!mWaiting)
                return;
            mWaiting = false;
            mDone = mWatched;
            mDoneMs = nowMs - mWatched.sentMs;
        }

        // The answer came, but not that the work was done: nothing is waited for any more.
        void gaveUp() { mGaveUp = mWaiting; }

        std::uint64_t stuckFrame() const { return mWaiting && !mGaveUp ? mWatched.frame : 0; }
        // Those made since the frame watched before: the frames between the two were watched by nobody.
        std::uint64_t stuckPipelines() const { return stuckFrame() ? mWatchedPipelines : 0; }

        std::string describe(double nowMs) const
        {
            std::string out;
            char b[200];
            if (mWaiting)
            {
                std::snprintf(b, sizeof(b), "frame %llu was sent %.0f ms before and did not finish %s, %llu more behind it",
                    n(mWatched.frame), nowMs - mWatched.sentMs, work(mWatched).c_str(), n(mBehind));
                out = b;
            }
            if (mDoneMs >= 0.0)
            {
                std::snprintf(b, sizeof(b), "last finished: frame %llu in %.0f ms %s", n(mDone.frame), mDoneMs,
                    work(mDone).c_str());
                out += (out.empty() ? "the GPU was not behind; " : "; ") + std::string(b);
            }
            return out.empty() ? "no frame was sent" : out;
        }

    private:
        static unsigned long long n(std::uint64_t v) { return static_cast<unsigned long long>(v); }
        static std::string work(const FrameWork& w)
        {
            char b[100];
            std::snprintf(b, sizeof(b), "(%llu draws, %llu passes, %llu new pipelines)", n(w.draws), n(w.passes),
                n(w.newPipelines));
            return b;
        }

        bool mWaiting = false, mGaveUp = false;
        std::uint64_t mBehind = 0, mPipelines = 0, mWatchedPipelines = 0;
        FrameWork mWatched, mDone;
        double mDoneMs = -1.0;
    };

    inline Trail gTrail; // the scene's frames (wgpu_scene.cpp endFrame), read by omw_webgpu.cpp onDeviceLost
}
