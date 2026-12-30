// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2107: also what was written to the GPU for that frame, which targets and buffers were made since the watched frame
// before (made(): only when one is made), and at a loss how long it can have run at most (verdict()).
// Finding 824: what the GPU was doing when the device was lost. "DXGI_ERROR_DEVICE_HUNG" does not say
// whether one frame ran past the driver's time limit or the GPU failed at once, nor what the frame held.
// One submit at a time is watched (wgpu_scene.cpp whenWorkDone), so this costs one callback every few
// frames. Pure, no webgpu.h (test/wg_losttrail_test.cpp).
// Finding 1319: the same watch tells the page of a GPU that hangs and never reports a loss: the frame it still
// waits for (stuckFrame) and whether pipelines were made before it (stuckPipelines), which a driver may build for
// many seconds. The page counts the time (play/index.html gpuWatch): it knows when it was hidden or asleep.
// Finding 2582: a browser that refuses every question and reports no loss is no better than one that never answers: from
// the second refusal in a row on, the frame of the first is the one that did not finish, until a question is answered.
// A browser that has no such question (notAsked) has refused nothing: a healthy game there must not be started anew.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

namespace omw::wg::lost
{
    struct FrameWork
    {
        std::uint64_t frame = 0;
        double sentMs = 0.0;
        std::uint64_t draws = 0, passes = 0, newPipelines = 0;
        std::uint64_t bytes = 0; // written to buffers and textures
    };

    struct MadeKind
    {
        const char* name = nullptr; // a literal
        std::uint64_t count = 0, bytes = 0;
    };

    // What was made since the frame watched before, by kind.
    struct Made
    {
        std::array<MadeKind, 10> kinds;
        std::size_t used = 0;

        void add(const char* name, std::uint64_t bytes)
        {
            std::size_t i = 0;
            while (i < used && std::strcmp(kinds[i].name, name) != 0)
                ++i;
            if (i == kinds.size())
                return;
            if (i == used)
                kinds[used++].name = name;
            ++kinds[i].count;
            kinds[i].bytes += bytes;
        }
    };

    // Frames sent behind a watched one: nobody watches them, and they may still run when the next one is watched.
    struct Unwatched
    {
        std::uint64_t count = 0, first = 0;
        double sentMs = 0.0; // of the first
    };

    class Trail
    {
    public:
        // Finding 824: the watched frame went out in pieces (wg_split.hpp): what each began with, a literal.
        static constexpr std::size_t kPieces = 8;
        // Whether submitted() will watch the frame about to be sent.
        bool watchesNext() const { return !mWaiting || mGaveUp; }
        void pieces(const std::array<const char*, kPieces>& names, std::size_t count)
        {
            mPieceNames = names;
            mPieces = count;
            mPiecesDone = 0;
        }
        void pieceFinished()
        {
            if (mWaiting && !mGaveUp && mPiecesDone < mPieces)
                ++mPiecesDone;
        }

        // After a frame's submit. True: watch this one, and call finished() when its work is done.
        bool submitted(const FrameWork& w)
        {
            mPipelines += w.newPipelines;
            if (mWaiting && !mGaveUp)
            {
                if (mBehind++ == 0)
                    mFirstBehind = { 1, w.frame, w.sentMs };
                return false;
            }
            // Refused, not finished (the browser refuses when its graphics process has died): the first such frame is
            // the one a loss is about, and it was over by now. A browser that cannot be asked (notAsked) refused nothing.
            if (mWaiting && mRefused > 0 && mRefusedAt < 0.0)
            {
                mRefusedWork = mWatched;
                mRefusedMade = mWatchedMade;
                mRefusedBefore = mBefore;
                mRefusedBehind = mBehind;
                mRefusedAt = w.sentMs;
            }
            mWaiting = true;
            mGaveUp = false;
            mBehind = 0;
            mBefore = mOpen;
            mOpen = Unwatched();
            mWatchedMade = mMade;
            mMade = Made();
            mWatched = w;
            mPieces = mPiecesDone = 0;
            mWatchedPipelines = mPipelines;
            mPipelines = 0;
            return true;
        }

        void finished(double nowMs)
        {
            if (!mWaiting)
                return;
            mWaiting = false;
            mRefused = 0;
            mDone = mWatched;
            mDoneMs = nowMs - mWatched.sentMs;
            mRefusedAt = -1.0;
            mBefore = Unwatched();
            mOpen = mBehind ? Unwatched{ mBehind, mFirstBehind.first, mFirstBehind.sentMs } : Unwatched();
        }

        // The answer came, but not that the work was done: nothing is waited for any more.
        void gaveUp()
        {
            if (!mWaiting || mGaveUp)
                return;
            mGaveUp = true;
            if (++mRefused == 1)
                mRefusedSince = mWatched.frame;
        }

        // This browser cannot be asked at all: nobody waits, and it is no refusal, however many frames go by.
        void notAsked()
        {
            if (mWaiting)
                mGaveUp = true;
        }

        std::uint64_t stuckFrame() const
        {
            if (mRefused > 1)
                return mRefusedSince;
            return mWaiting && !mGaveUp ? mWatched.frame : 0;
        }
        // Those made since the frame watched before: the frames between the two were watched by nobody.
        std::uint64_t stuckPipelines() const { return stuckFrame() ? mWatchedPipelines : 0; }

        // A render target or a big buffer was made (`name`: a literal).
        void made(const char* name, std::uint64_t bytes) { mMade.add(name, bytes); }

        // For a loss: how long the oldest frame that may not have finished can have run at most. Windows ends a piece of
        // work after 2 s, so there less than that was no long frame; other systems end work earlier, and a loss can come
        // from outside. More is a long frame, a card stuck on one bad command (noticed only when the 2 s are over), or a page
        // that stood still.
        const char* verdict(double nowMs) const
        {
            if (mGaveUp && mRefused == 0)
                return ""; // this browser cannot be asked: nobody knows how long that frame ran
            const bool refused = mRefusedAt >= 0.0;
            const Unwatched& u = !mWaiting ? mOpen : refused ? mRefusedBefore : mBefore;
            if (!mWaiting && !u.count)
                return "";
            const double sent = u.count ? u.sentMs : (refused ? mRefusedWork : mWatched).sentMs;
            return (mWaiting && refused ? mRefusedAt : nowMs) - sent < 1800.0
                ? "less than 2 s: "
                : "about 2 s or more, a frame that ran long, a card that got stuck or a page that stood still: ";
        }

        std::string describe(double nowMs) const
        {
            std::string out;
            char b[200];
            if (mWaiting)
            {
                const bool refused = mRefusedAt >= 0.0;
                const FrameWork& w = refused ? mRefusedWork : mWatched;
                std::snprintf(b, sizeof(b), "frame %llu was sent %.0f ms before and %s ", n(w.frame),
                    (refused ? mRefusedAt : nowMs) - w.sentMs,
                    mGaveUp && mRefused == 0 ? "this browser cannot say whether it finished" : "did not finish");
                out = b + work(w) + ", " + std::to_string(refused ? mRefusedBehind : mBehind) + " more behind it";
                if (!refused && mPieces > 1)
                {
                    out += ", " + std::to_string(mPiecesDone) + " of its " + std::to_string(mPieces) + " pieces finished";
                    if (mPiecesDone < mPieces)
                        out += std::string(", the next began with ") + mPieceNames[mPiecesDone];
                }
                if (const Unwatched& u = refused ? mRefusedBefore : mBefore; u.count)
                    out += ", nor perhaps " + unwatched(u, refused ? mRefusedAt : nowMs);
                out += news(", new with it: ", refused ? mRefusedMade : mWatchedMade);
                if (!refused)
                    out += news(", new after it: ", mMade);
            }
            else if (mOpen.count)
                out = "perhaps not finished: " + unwatched(mOpen, nowMs);
            if (mDoneMs >= 0.0)
            {
                std::snprintf(b, sizeof(b), "last finished: frame %llu in %.0f ms %s", n(mDone.frame), mDoneMs,
                    work(mDone).c_str());
                out += (out.empty() ? "the GPU was not behind; " : "; ") + std::string(b);
            }
            if (!mWaiting && !out.empty())
                out += news("; new since: ", mMade);
            return out.empty() ? "no frame was sent" : out;
        }

    private:
        std::array<const char*, kPieces> mPieceNames{};
        std::size_t mPieces = 0, mPiecesDone = 0;
        static unsigned long long n(std::uint64_t v) { return static_cast<unsigned long long>(v); }
        static std::string work(const FrameWork& w)
        {
            char b[100];
            std::snprintf(b, sizeof(b), "(%llu draws, %llu passes, %llu new pipelines", n(w.draws), n(w.passes),
                n(w.newPipelines));
            return b + (w.bytes >> 20 ? ", " + std::to_string(w.bytes >> 20) + " MB written)" : std::string(")"));
        }
        static std::string unwatched(const Unwatched& u, double nowMs)
        {
            char b[120];
            std::snprintf(b, sizeof(b), "%llu nobody watched, from frame %llu on, sent %.0f ms before", n(u.count), n(u.first),
                nowMs - u.sentMs);
            return b;
        }
        static std::string news(const char* head, const Made& m)
        {
            std::string out;
            for (std::size_t i = 0; i < m.used; ++i)
            {
                const MadeKind& k = m.kinds[i];
                out += (i ? ", " : head) + std::string(k.name);
                if (k.count > 1)
                    out += " x" + std::to_string(k.count);
                out += " " + std::to_string(k.bytes >> 20) + " MB";
            }
            return out;
        }

        bool mWaiting = false, mGaveUp = false;
        std::uint64_t mBehind = 0, mPipelines = 0, mWatchedPipelines = 0;
        std::uint64_t mRefused = 0, mRefusedSince = 0; // questions refused in a row, and the frame of the first
        FrameWork mWatched, mDone;
        double mDoneMs = -1.0;
        Made mMade, mWatchedMade, mRefusedMade;
        FrameWork mRefusedWork;
        std::uint64_t mRefusedBehind = 0;
        Unwatched mFirstBehind, mOpen, mBefore, mRefusedBefore; // mOpen: behind the frame that finished last
        double mRefusedAt = -1.0; // when the frame after it was sent; below 0: none refused since the last answer
    };

    inline Trail gTrail; // the scene's frames (wgpu_scene.cpp endFrame), read by omw_webgpu.cpp onDeviceLost
}
