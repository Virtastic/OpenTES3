// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// See WASM_ADAPTATIONS.md at the repository root.
#ifndef OPENMW_MWRENDER_WEBFOG_H
#define OPENMW_MWRENDER_WEBFOG_H

namespace MWRender::WebFog
{
    struct Range
    {
        float mStart;
        float mEnd;
    };

    // OT3-917: the web build's exterior land fog with "use distant fog" on.
    //
    // Upstream computes the weather's land fog from [Fog] distant land fog start/end alone
    // (FogManager::configure: start = dlFactor * (S - dlOffset * E), end = dlFactor * (1 - dlOffset) * E),
    // with no regard to the view distance. The page writes one reference pair for every quality
    // tier (S/E = 18432/24576 since OT3-958; upstream's default end is 40960), so a weather's
    // visibility is the same on every tier,
    // and this clips it to the distance actually drawn: when the weather's fog would end beyond the
    // view distance, both ends shrink by the same factor so the fog ends AT the view distance. Then
    // no tier, and no view distance a player picks with the Options slider, draws land unfogged to
    // the far plane and cuts it off there; a foggy weather that ends nearer is left as it is.
    inline Range distantLandFog(float start, float end, float dlFactor, float dlOffset, float viewDistance)
    {
        Range r{ dlFactor * (start - dlOffset * end), dlFactor * (1.0f - dlOffset) * end };
        if (viewDistance > 0.0f && r.mEnd > viewDistance)
        {
            const float k = viewDistance / r.mEnd;
            r.mStart *= k;
            r.mEnd = viewDistance;
        }
        return r;
    }
}

#endif
