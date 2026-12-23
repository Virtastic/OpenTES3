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

    // OT3-2742 (?lowfog=1, low only): where a light weather's fog starts, as a fraction of where it ends. The reference pair starts
    // it at 0.75 of the end; on low, which has no aerial haze under it, that is no fog at all to 6144 units and all of it by 8192:
    // a hill turns from dark rock to white within a few steps, and half a tree can stand in it. The original starts clear
    // weather's at 0.31 of 7168. `fraction` 0 = off. By the weather's own end, before the clip to the view distance (which moves):
    // none up to 4096 (Foggy, Ashstorm, Blight, Blizzard, the same on every tier: OT3-917), all of it from 7168 (Snow and lighter).
    inline float earlyFogStart(Range land, float weatherEnd, float fraction)
    {
        const float early = fraction * land.mEnd;
        const float share = weatherEnd <= 4096.f ? 0.f : weatherEnd >= 7168.f ? 1.f : (weatherEnd - 4096.f) / 3072.f;
        return fraction <= 0.f || early >= land.mStart ? land.mStart : land.mStart + share * (early - land.mStart);
    }

    // OT3-2729: how much nearer a room's fog has to stand, as a factor on its start and end. A room's fog ends at 7168 (OT3-1194)
    // whatever is drawn, but the far plane may stand nearer: the dynamic view distance halves itself on a slow machine (4096 on
    // low), and the slider goes lower still. Everything from `fadeStart` (0.9) of the view distance on is blended into the fog
    // colour in the last tenth, so a far wall in thin fog got a flat patch with hard edges. The fog now ends where that blend
    // starts, as the land's does, and as the original's rooms end theirs at the view distance. 1 whenever the fog ends before that.
    inline float roomFogScale(float end, float viewDistance, float fadeStart)
    {
        const float reach = viewDistance * fadeStart;
        return reach > 0.0f && end > reach ? reach / end : 1.0f;
    }

    // OT3-1047: the view distance the land fog is clipped to GLIDES. The dynamic view distance
    // (viewdistctl.lua) steps by 1024 units and the culling distance steps with it, but the fog
    // clipped to the live distance moved its whole band in one frame, so the far land (and the far
    // shore) brightened or darkened at once. The fog now follows the new distance over GLIDE_S,
    // eased (smoothstep). A new target mid-glide starts from where the fog is now (a reversal
    // turns smoothly, nothing jumps); snap() jumps at once (the Options slider, the ceiling, a
    // pinned distance).
    struct ViewGlide
    {
        static constexpr float GLIDE_S = 1.5f;

        float mFrom = 0.0f;
        float mTo = 0.0f;
        float mCur = 0.0f;
        float mT = GLIDE_S;
        bool mInit = false;

        void snap(float target)
        {
            mFrom = mTo = mCur = target;
            mT = GLIDE_S;
            mInit = true;
        }

        void set(float target)
        {
            if (!mInit)
                return snap(target);
            if (target == mTo)
                return;
            mFrom = mCur;
            mTo = target;
            mT = 0.0f;
        }

        // `dt` real seconds (0 while paused); returns the distance the fog is clipped to now.
        float step(float dt)
        {
            if (mT < GLIDE_S)
            {
                mT += dt > 0.0f ? dt : 0.0f;
                const float u = mT >= GLIDE_S ? 1.0f : mT / GLIDE_S;
                mCur = mFrom + (mTo - mFrom) * (u * u * (3.0f - 2.0f * u));
            }
            return mCur;
        }
    };
}

#endif
