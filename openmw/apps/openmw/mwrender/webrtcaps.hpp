#ifndef GAME_RENDER_WEBRTCAPS_H
#define GAME_RENDER_WEBRTCAPS_H

// OT3-1822 (W5, web): what the scene is drawn at after the GPU could not hold its render targets
// (play/index.html omwWebGpuRtOom, wasm-build/webgpu/wg_rtguard.hpp). Kept beside the player's settings
// and never written to them: a graphics card that ran short once must not lower [Video] internal
// render scale or [Water] rtt size for good, nor on another renderer.

#include <algorithm>
#include <functional>

namespace MWRender::WebRtCaps
{
    inline float sSceneScale = 1.f; // times [Video] internal render scale: the two below, multiplied
    inline float sCapScale = 1.f; // R4: 0.75, R7: 0.5
    // OT3-1127: a coarser picture while the graphics card is what makes the frames long (play/index.html omwDynRes*).
    inline float sLoadScale = 1.f;
    // The card is the limit and the page is about to draw fewer pixels, or just did: the view distance
    // (scripts/mp/viewdistctl.lua) leaves the land alone meanwhile, or the two would answer the same long frames.
    inline bool sCardLimit = false;
    inline bool sWaterHalved = false; // R5
    inline bool sNoScreenEffects = false; // R6: SSAO and god rays
    // Set while the scene exists: applies a change to it. Empty at boot (the values are read as it is made).
    inline std::function<void()> sApply;
    inline std::function<void()> sApplyScale; // the same for the size of the scene alone: the water keeps its textures

    inline int waterTextureSize(int setting)
    {
        return sWaterHalved ? std::max(1, setting / 2) : setting;
    }

    // Whether anything changed. A scale outside (0, 1] is ignored.
    inline bool set(float sceneScale, bool waterHalved, bool noScreenEffects)
    {
        if (!(sceneScale > 0.f && sceneScale <= 1.f))
            sceneScale = sCapScale;
        const bool changed = sceneScale != sCapScale || waterHalved != sWaterHalved
            || noScreenEffects != sNoScreenEffects;
        sCapScale = sceneScale;
        sSceneScale = sCapScale * sLoadScale;
        sWaterHalved = waterHalved;
        sNoScreenEffects = noScreenEffects;
        return changed;
    }

    // OT3-1127. Whether anything changed. A scale outside [0.2, 1] is ignored.
    inline bool setLoad(float scale)
    {
        if (!(scale >= 0.2f && scale <= 1.f) || scale == sLoadScale)
            return false;
        sLoadScale = scale;
        sSceneScale = sCapScale * sLoadScale;
        return true;
    }
}

#endif
