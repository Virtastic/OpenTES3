// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_BODYAHEAD_H
#define OPENMW_MWMP_BODYAHEAD_H

#include <algorithm>
#include <chrono>
#include <cstddef>
#include <string>
#include <utility>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

namespace MWMP
{
    /// OT3-3712: ?bodysteps=0 puts a body together as before: all of it in the frame that shows it, once more for each
    /// thing it wears. For a comparison (s2461).
    inline bool bodySteps()
    {
#ifdef __EMSCRIPTEN__
        static const bool on
            = EM_ASM_INT({ return new RegExp('[?&]bodysteps=0(?:&|#|$)').test(location.search) ? 0 : 1; }) != 0;
        return on;
#else
        return true;
#endif
    }

    /// OT3-3712: THE MESHES OF SOMEBODY ABOUT TO BE SHOWN, A FEW A FRAME. Their files are waited for (finding 927), but were
    /// read, decoded and handed to the graphics card in the one frame that put the body into the scene. Now that is
    /// done before, a share of the frame for all bodies together, whoever was named first first; the body comes when it is
    /// done, or kWaitS after its files came, however many stand before it (a body is shown late, never not; the frame that
    /// shows it then does the rest). The graphics card's own work comes on top, some 4 ms a frame more while there is any
    /// (RenderingManager's incremental compile). Only who is asked about costs anything.
    /// No engine headers: server/test/bodyahead3712.test.ts compiles this file.
    template <class Held>
    class BodyAhead
    {
    public:
        static constexpr double kFrameMs = 4.0; // or a tenth of the last frame; a piece begun is finished
        static constexpr double kMostMs = 20.0;
        static constexpr double kWaitS = 2.0; // from its files being here, the graphics card with it
        static constexpr double kCardS = 0.5; // of it at most for the card, once all is read
        static constexpr double kGoneS = 1.0; // not asked about for so long: nobody waits behind them
        static constexpr double kKeepS = 10.0; // what was made is held for the body so long, then the cache decides

        /// `key` is to be shown, or its new gear. The last thing said of a key counts.
        void name(const std::string& key, std::vector<std::string> files, double now)
        {
            std::erase_if(mBodies, [&](const Body& b) { return b.mKey == key; });
            if (!files.empty())
                mBodies.push_back({ key, std::move(files), {}, now });
        }

        /// May `key` be shown? Asked once a frame or more, and does this frame's share of the work.
        /// `here()`: are its files on the device? `load(file)`: what must be held of it. `ready(held)`: is the graphics
        /// card done with it?
        template <class Here, class Load, class Ready, class Clock = std::chrono::steady_clock>
        bool made(const std::string& key, double now, Here&& here, Load&& load, Ready&& ready, Clock = {})
        {
            frame(now);
            const auto it = std::find_if(mBodies.begin(), mBodies.end(), [&](const Body& b) { return b.mKey == key; });
            if (it == mBodies.end() || it->mDone)
                return true;
            Body& body = *it;
            body.mAsked = now;
            if (body.mHere < 0.0)
            {
                if (!here())
                    return false;
                body.mHere = now;
            }
            if (now - body.mHere >= kWaitS)
                return body.mDone = true;
            if (body.mHeld.size() < body.mFiles.size())
            {
                // One after the other: ten half made are ten who are not seen.
                for (auto other = mBodies.begin(); other != it; ++other)
                    if (other->mHere >= 0.0 && !other->mDone && other->mHeld.size() < other->mFiles.size()
                        && now - other->mAsked <= kGoneS)
                        return false;
                while (body.mHeld.size() < body.mFiles.size() && mSpent < mShare)
                {
                    const auto start = Clock::now();
                    body.mHeld.push_back(load(body.mFiles[body.mHeld.size()]));
                    mSpent += std::chrono::duration<double, std::milli>(Clock::now() - start).count();
                }
                if (body.mHeld.size() < body.mFiles.size())
                    return false;
                body.mRead = now;
            }
            body.mDone = now - body.mRead >= kCardS || std::all_of(body.mHeld.begin(), body.mHeld.end(), ready);
            return body.mDone;
        }

        /// Once a frame: a new share, and what was made for those nobody has asked about lately is let go of.
        void frame(double now)
        {
            if (now == mFrame)
                return;
            const double last = mFrame < 0.0 ? 0.0 : (now - mFrame) * 1000.0;
            mShare = std::clamp(last / 10.0, kFrameMs, kMostMs);
            mSpent = 0.0;
            mFrame = now;
            std::erase_if(mBodies, [&](const Body& b) { return now - b.mAsked > kKeepS; });
        }

        std::size_t size() const { return mBodies.size(); }

    private:
        struct Body
        {
            std::string mKey;
            std::vector<std::string> mFiles;
            std::vector<Held> mHeld; // of the first so many files
            double mAsked;
            double mHere = -1.0; // since when its files are
            double mRead = -1.0; // since when all of it is made
            bool mDone = false;
        };

        std::vector<Body> mBodies; // in the order they were named
        double mFrame = -1.0;
        double mSpent = 0.0;
        double mShare = kFrameMs;
    };
}

#endif
