// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWPHYSICS_STORMWIND_H
#define OPENMW_MWPHYSICS_STORMWIND_H

namespace MWPhysics
{
    // Finding 2657. An ash storm, a blight storm and a blizzard push whoever walks in them: a quarter faster before the
    // wind, a quarter slower against it. The original asks once, for the sky over the player: everybody it moves is near.
    // The sim peer moves people in every region and in houses, and its own player stands outdoors at one spot: a storm there
    // blew through every tavern in the world, and in a storm anywhere else only the player felt the wind.

    template <class Vec>
    struct StormWind
    {
        bool mStorm = false;
        Vec mDirection{};
    };

    /// \a own: over the body itself, asked for on the sim peer only; \a sky: over this engine's own player.
    template <class Vec>
    const StormWind<Vec>& windOver(bool simPeer, const StormWind<Vec>& own, const StormWind<Vec>& sky)
    {
        return simPeer ? own : sky;
    }

    /// What a walk of \a speed becomes. \a cosine: of the angle between the wind and the walk.
    inline float windPace(float walkMult, float cosine)
    {
        return 1.f + walkMult * cosine;
    }
}

#endif
