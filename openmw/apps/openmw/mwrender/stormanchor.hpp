// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_MWRENDER_STORMANCHOR_H
#define OPENMW_MWRENDER_STORMANCHOR_H

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <limits>
#include <vector>

namespace MWRender
{
    /// OT3-1651: the blizzard's flakes hold their place in the world while the player walks, as rain and snow do.
    /// Their wrap-around box does not fit the blizzard: its two emitters (meshes/blizzard.nif) are a band 2048
    /// units wide across the wind and some 2600 to 3000 units upwind, and a flake is blown past the player, ever
    /// faster (about 1200 units a second there), for thousands of units. So a flake is moved back by what the
    /// player walked, and only across the wind, where the band is filled evenly, does one that leaves it on one
    /// side come in on the other. Along the wind the emitters send new ones. The height stays as it was.
    namespace StormAnchor
    {
        inline constexpr float kWidth = 2048.f;
        /// Farther in one frame is a teleport: the storm comes along.
        inline constexpr float kJump = 512.f;

        /// x, y: a flake's place from the player. moved: the player's step. across: unit, square to the wind.
        inline void hold(float& x, float& y, float movedX, float movedY, float acrossX, float acrossY)
        {
            if (movedX * movedX + movedY * movedY <= kJump * kJump)
            {
                x -= movedX;
                y -= movedY;
            }
            const float side = x * acrossX + y * acrossY;
            const float back = kWidth * std::floor(side / kWidth + 0.5f);
            x -= acrossX * back;
            y -= acrossY * back;
        }
    }

    /// OT3-1272: the puffs and flakes of an ash or blight storm stay in the air they were born in while the player walks. The storm of
    /// meshes/ashcloud.nif is short: a puff starts some 600 units upwind and lives 2.7 to 4 seconds. Held in the world and no
    /// more, all of it would lag behind a runner, who has none before him when he runs with the wind. So a new one starts farther
    /// on, by a part, another for each, of the way the player makes while it lives. Over all of them that is the storm of one who
    /// stands, drawn out along his way: nowhere a hole, nowhere a heap. One per particle system.
    class StormStream
    {
    public:
        using Vec = std::array<float, 3>;
        /// Faster than this the storm falls behind: there are too few puffs to fill a longer way.
        static constexpr float kFastest = 800.f;
        /// A puff that starts farther on may start in full view, so it comes in over this time.
        static constexpr float kSwell = 0.5f;

        /// Once a frame. step: the player's, in the world.
        void begin(const Vec& step, float dt)
        {
            ++mFrame;
            const float way = length(step);
            mStep = way > StormAnchor::kJump ? Vec{} : step; // a teleport: the storm comes along
            if (way > StormAnchor::kJump)
                mSpeed = {};
            else if (dt > 0.f)
            {
                const float share = 1.f - std::exp(-dt / 0.3f); // a nodding head is no walk
                // Nor is a camera that a wall lets out again, or that goes from the first to the third person: 192 units in one frame.
                const float pace = way > kFastest * dt ? kFastest / way : 1.f / dt;
                for (int i = 0; i < 3; ++i)
                    mSpeed[i] += (step[i] * pace - mSpeed[i]) * share;
            }
        }

        /// The living particle in a slot, its place from the player. \return how much of its alpha it has
        float hold(std::size_t slot, float age, float life, Vec& place)
        {
            const bool known = slot < mSlots.size();
            const bool born = known ? age < mSlots[slot].mAge : mFrame > 1; // the storm as it is loaded is not young
            if (!known)
                mSlots.resize(slot + 1);
            Slot& s = mSlots[slot];
            s.mAge = age;
            for (int i = 0; i < 3; ++i)
                place[i] -= mStep[i];
            if (born)
            {
                mPart += 0.618034f; // evenly spread, however few there are
                mPart -= std::floor(mPart);
                for (int i = 0; i < 3; ++i)
                    place[i] += mSpeed[i] * mPart * life;
                s.mSwells = std::min(1.f, length(mSpeed) / 100.f);
            }
            const float grown = std::clamp(age / kSwell, 0.f, 1.f);
            return 1.f - s.mSwells * (1.f - grown);
        }

    private:
        struct Slot
        {
            float mAge = std::numeric_limits<float>::max(); // empty: the next in it is a new one
            float mSwells = 0.f;
        };

        static float length(const Vec& v) { return std::sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); }

        std::vector<Slot> mSlots;
        Vec mStep{};
        Vec mSpeed{};
        float mPart = 0.f;
        int mFrame = 0;
    };
}

#endif
