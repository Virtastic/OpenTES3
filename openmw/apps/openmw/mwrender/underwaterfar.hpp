// OT3-1340 (U6): the far plane under water. Header-only and dependency-free, so a host test compiles it.
#ifndef OPENMW_MWRENDER_UNDERWATERFAR_H
#define OPENMW_MWRENDER_UNDERWATERFAR_H

#include <algorithm>
#include <cmath>

namespace MWRender
{
    /// How far past the underwater fog's end the far plane sits (the fog is radial, the plane planar, so
    /// every pixel past this is past the end and fully fog colour; the margin is only for the blend's edge).
    constexpr float sUnderwaterFarMargin = 256.f;

    /// The cap on the far plane while the camera is under water: the underwater fog end the fog manager
    /// computed this frame plus the margin; 0 = no cap (above water, or the fog ends past the view distance).
    inline float underwaterFarCap(bool underwater, float fogEnd, float viewDistance)
    {
        if (!underwater || !(fogEnd > 0.f))
            return 0.f;
        const float cap = fogEnd + sUnderwaterFarMargin;
        return cap < viewDistance ? cap : 0.f;
    }

    /// OT3-3384: the cap in thick weather (ash, blight, blizzard, fog), 0 = none. Nothing past the fog's end can be told from
    /// the fog, yet all of it was drawn to the view distance, and tree crowns stood as flat shapes before the moving clouds.
    /// `blendStart`: from this share of the far plane on the picture melts into the sky, so that begins where the fog has
    /// closed. Fog that ends past 4096 (rain and lighter) gets a cap that runs away from it: during a change of weather the
    /// cap comes in from the view distance and never cuts all at once. In steps of 3 percent, well inside the melting (a tenth
    /// of the far plane): steps of 512 took hills and crowns off the sky slab by slab. Not finer: each new projection makes WebGPU
    /// record its kept draws again. Never nearer than the sky's own meshes (2000).
    /// `storm`: 1 where the fog ends at 7168 as in the original (OT3-3696): the picture ends there too, nothing runs away.
    inline float stormFarCap(float fogEnd, float blendStart, float viewDistance, float storm = 0.f)
    {
        if (!(fogEnd > 0.f) || !(blendStart > 0.f))
            return 0.f;
        const float reach = fogEnd / blendStart + 2.f * std::max(0.f, fogEnd - 4096.f) * (1.f - storm);
        const float steps = std::max(0.f, std::ceil(std::log(reach / 2112.f) / std::log(1.03f)));
        const float cap = 2112.f * std::pow(1.03f, steps);
        return cap < viewDistance ? cap : 0.f;
    }

    /// The far plane in effect: the viewing distance, cut to the cap when there is one.
    inline float effectiveFar(float viewDistance, float cap, float nearClip)
    {
        if (cap <= 0.f)
            return viewDistance;
        return std::max(std::min(viewDistance, cap), nearClip + 1.f);
    }
}

#endif
