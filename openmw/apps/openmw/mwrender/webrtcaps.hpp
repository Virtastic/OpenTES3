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
    inline float sSceneScale = 1.f; // times [Video] internal render scale (R4: 0.75, R7: 0.5)
    inline bool sWaterHalved = false; // R5
    inline bool sNoScreenEffects = false; // R6: SSAO and god rays
    // Set while the scene exists: applies a change to it. Empty at boot (the values are read as it is made).
    inline std::function<void()> sApply;

    inline int waterTextureSize(int setting)
    {
        return sWaterHalved ? std::max(1, setting / 2) : setting;
    }

    // Whether anything changed. A scale outside (0, 1] is ignored.
    inline bool set(float sceneScale, bool waterHalved, bool noScreenEffects)
    {
        if (!(sceneScale > 0.f && sceneScale <= 1.f))
            sceneScale = sSceneScale;
        const bool changed = sceneScale != sSceneScale || waterHalved != sWaterHalved
            || noScreenEffects != sNoScreenEffects;
        sSceneScale = sceneScale;
        sWaterHalved = waterHalved;
        sNoScreenEffects = noScreenEffects;
        return changed;
    }
}

#endif
