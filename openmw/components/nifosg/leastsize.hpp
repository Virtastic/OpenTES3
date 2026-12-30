// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_COMPONENTS_NIFOSG_LEASTSIZE_H
#define OPENMW_COMPONENTS_NIFOSG_LEASTSIZE_H

// OT3-1195: a small flame far off keeps a least size on the screen and gives off the same light in all. A candle's particles are
// 5 units wide, under a pixel and a half at 3,000 units at 1080p, so each hits a pixel's middle or misses it as it moves and the flame
// crawls and winks. Pure functions (no OSG, no settings): the host test (server/test/farflame.test.ts) runs them as they are.

#include <algorithm>

namespace NifOsg::LeastSize
{
    // No particle grows more than this. A sixteenth of its light a pixel is about what a picture of 8 bits can still add up.
    constexpr float sMost = 4.f;

    // Whether a particle system can be made wider and dimmer at once: it is blended by its own alpha (one that is added whole, ONE and
    // ONE, takes no notice of it, and wider would only be brighter), there is no alpha test to fall under, the vertex colour carries the
    // alpha, and it is a light: added to the picture, or laid over it and shining by itself. Dark smoke stays as it is.
    // bySource: the source's factor is SRC_ALPHA. added, over: the picture's is ONE, or ONE_MINUS_SRC_ALPHA.
    inline bool fits(bool bySource, bool added, bool over, bool alphaTest, bool vertexAlpha, float emission)
    {
        return bySource && !alphaTest && vertexAlpha && (added || (over && emission >= 0.9f));
    }

    // How much wider every particle is drawn, each about its own middle. least: pixels across, 0 = never. size: half a particle's width,
    // in its own space. scale: that space to the world's. focal: pixels a unit covers at depth 1. depth: from the eye along the view.
    // Exactly 1 where the largest particle is that wide already, and behind the eye.
    inline float widen(float least, float size, float scale, float focal, float depth)
    {
        const float width = 2.f * size * scale * focal;
        if (!(least > 0.f) || !(width > 0.f) || !(depth > 0.f) || width >= least * depth)
            return 1.f;
        return std::min(least * depth / width, sMost);
    }

    // The share of its alpha that keeps the light of all its pixels together the same, for a particle by itself. Where many lie on one
    // another and add up to more than full brightness, a picture of 8 bits (low) cut the rest off; spread out it is not cut, so such
    // a flame gives more light than before: at 1.6 pixels wide and four times too bright, 3.7 times. A display curve does the same more
    // softly. On 8 bits the faintest rim of a sprite rounds to nothing instead.
    inline float dim(float wider)
    {
        return 1.f / (wider * wider);
    }
}

#endif
