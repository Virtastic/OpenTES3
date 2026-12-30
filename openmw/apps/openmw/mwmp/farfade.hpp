// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWMP_FARFADE_HPP
#define OPENMW_MWMP_FARFADE_HPP

#include <algorithm>
#include <vector>

// OT3-3299: A FRIEND WHO COMES INTO VIEW IN THE DISTANCE FADES IN.
//
// Another player is drawn as far as the land is and fades over its last tenth (finding 1512). But their body is made
// only when their cell touches ours, 8,192 units away at the least: nearer than that tenth on mid and high. They were
// there from one picture to the next. So whoever is first drawn past the actors processing range gets half a second.
// By the player, not by the body: a body built anew (new clothes) stands for somebody who was drawn a moment ago, and
// does not blink. Inside the range everybody is there at once, as before: somebody who steps out of a door.
//
// OT3-3725 ([Game] web far players leave): WHO LOSES THEIR FAR PLACE IN A CROWD FADES OUT, and comes back the same way. The
// place counts from 0 to 1 (place()), half a second each way, and they are drawn as far as the land is until it is 0.
namespace MWMP
{
    constexpr float sFarFadeTime = 0.5f;
    // Not drawn for this long: they are new again. A body is rebuilt within a few frames.
    constexpr float sFarFadeGone = 1.f;
    // The most one frame counts for: the long one in which a place is loaded would use the fade up.
    constexpr float sFarFadeStep = 0.1f;

    class FarFade
    {
    public:
        // Once a frame, before drawn().
        void advance(float duration) { mNow += std::clamp(duration, 0.f, sFarFadeStep); }

        // This player is drawn in this frame, `far` past the actors processing range or not. How much of them shows, 0 to 1.
        float drawn(int player, bool far)
        {
            auto it = std::find_if(mPlayers.begin(), mPlayers.end(), [&](const Seen& s) { return s.mPlayer == player; });
            if (it == mPlayers.end() || mNow - it->mLast > sFarFadeGone)
            {
                std::erase_if(mPlayers, [&](const Seen& s) { return mNow - s.mLast > sFarFadeGone; });
                mPlayers.push_back({ player, far ? mNow : mNow - sFarFadeTime, mNow });
                it = mPlayers.end() - 1;
            }
            it->mLast = mNow;
            return static_cast<float>(std::clamp((mNow - it->mSince) / sFarFadeTime, 0., 1.));
        }

        // Instead of drawn(), OT3-3725. Asked in every frame for every player's body: `has` a far place, `far` past the actors
        // processing range. How much the place counts, 0 to 1: who is new out there begins at 0, who is new nearer has it whole.
        float place(int player, bool has, bool far)
        {
            auto it = std::find_if(mPlayers.begin(), mPlayers.end(), [&](const Seen& s) { return s.mPlayer == player; });
            if (it == mPlayers.end() || mNow - it->mLast > sFarFadeGone)
            {
                std::erase_if(mPlayers, [&](const Seen& s) { return mNow - s.mLast > sFarFadeGone; });
                if (far && !has)
                    return 0.f; // hidden, and nothing to remember
                mPlayers.push_back({ player, mNow, mNow, has && !far ? 1.f : 0.f });
                it = mPlayers.end() - 1;
            }
            // A body made anew is asked about once before the places are given out, so it has none yet: however long it took to
            // make, that costs a fifth at the most, and is won back at once.
            const float step = std::min(static_cast<float>(mNow - it->mLast), sFarFadeStep) / sFarFadeTime;
            it->mPlace = std::clamp(it->mPlace + (has ? step : -step), 0.f, 1.f);
            it->mLast = mNow;
            return it->mPlace;
        }

    private:
        struct Seen
        {
            int mPlayer;
            double mSince; // when they came into view
            double mLast; // when they were last drawn
            float mPlace = 1.f; // place()
        };
        std::vector<Seen> mPlayers; // who is drawn now: a few dozen at most
        double mNow = 0.;
    };
}

#endif
