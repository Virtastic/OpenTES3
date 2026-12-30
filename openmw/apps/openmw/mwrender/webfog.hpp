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

    // OT3-1197 (?stormfog=1, only without the aerial haze): Foggy, Ashstorm, Blight and Blizzard (an end of 4096 or nearer) thicken
    // from near by. The reference pair left an ash storm clear to 1229 units and closed it at 2458; the original's starts at the eye
    // (depths of 1.0 to 2.8). Not by those depths: the original's end is 7168, and 2.8 on ours would hide 0.8 at 512 units.
    // Fog and blizzard start at the eye. Ash and blight, whose haze stands higher (`hazeHeight`, webaerial.hpp heightForWeather: 3000, the
    // others 2500 at most), at a quarter of their end: from the eye, low was thicker than medium (ash at 13 m 0.38 against 0.21).
    // The end stays, and with it what fog hides. From 7168 (Snow and lighter) nothing changes; between, only a change of weather.
    inline float stormFogStart(Range land, float weatherEnd, float hazeHeight)
    {
        const float dust = hazeHeight <= 2500.f ? 0.f : hazeHeight >= 3000.f ? 1.f : (hazeHeight - 2500.f) / 500.f;
        const float storm = 0.25f * land.mEnd * dust;
        const float share = weatherEnd <= 4096.f ? 1.f : weatherEnd >= 7168.f ? 0.f : (7168.f - weatherEnd) / 3072.f;
        return storm >= land.mStart ? land.mStart : land.mStart + share * (storm - land.mStart);
    }

    // OT3-3696 (?stormsight=1): the four weathers whose fog stands nearer than the original's, by weather.cpp's order: fog, ash, blight,
    // blizzard. One cause: the table of factors that comes with distant fog (0.16 to 0.2 of the reference, less 30 to 70 percent) ends
    // them at 1180 to 3441 units, where the original ends every weather at its view of 7168. The haze of medium and high adds to it.
    // Every other weather is seen farther than there, snow too.
    inline float nearerThanOriginal(int weather)
    {
        return weather == 2 || weather == 6 || weather == 7 || weather == 9 ? 1.f : 0.f;
    }
    // The land fog depth the original's rule is given. Fog by night has 1.9: half of a tree 15 m away gone, what OT3-958 was
    // about; it keeps the day's (1.0). The others keep the hour's.
    inline float originalDepth(int weather, float hour, float day) { return weather == 2 && day > 0.f ? day : hour; }
    // The original's rule: from view * (1 - depth) to its longest view, 7168. Half the land goes at 51 m in fog, 46 in ash and blight. A
    // blizzard (2.8) lies on everything: two thirds white at one's feet, nine tenths at 74 m, where ours let one see 12 m and then
    // nothing. Red Mountain has blight all the time. `share`: how much of such a weather it is, between 0 and 1 in a change.
    inline Range originalFog(Range land, float fogDepth, float viewDistance, float share)
    {
        const float view = viewDistance > 0.f && viewDistance < 7168.f ? viewDistance : 7168.f;
        return { land.mStart + share * (view * (1.f - fogDepth) - land.mStart), land.mEnd + share * (view - land.mEnd) };
    }
    // What is left of the haze. By the square: it goes sooner than the storm comes, so a change of weather does not close and open again.
    inline float hazeLeft(float share) { return (1.f - share) * (1.f - share); }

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
