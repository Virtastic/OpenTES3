// OT3-1340 (U6): the far plane under water. Header-only and dependency-free, so a host test compiles it.
#ifndef OPENMW_MWRENDER_UNDERWATERFAR_H
#define OPENMW_MWRENDER_UNDERWATERFAR_H

#include <algorithm>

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

    /// The far plane in effect: the viewing distance, cut to the cap when there is one.
    inline float effectiveFar(float viewDistance, float cap, float nearClip)
    {
        if (cap <= 0.f)
            return viewDistance;
        return std::max(std::min(viewDistance, cap), nearClip + 1.f);
    }
}

#endif
