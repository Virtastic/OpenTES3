// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1271 (SP5): which particle systems need the per-frame back-to-front sort.
#ifndef OPENMW_COMPONENTS_NIFOSG_PARTICLESORT_H
#define OPENMW_COMPONENTS_NIFOSG_PARTICLESORT_H

namespace NifOsg
{
    // GL enum values (fixed by the GL spec), so this header needs no GL include and a host test can use it.
    namespace ParticleSortGL
    {
        constexpr unsigned ZERO = 0, ONE = 1, SRC_COLOR = 0x0300, ONE_MINUS_SRC_COLOR = 0x0301, SRC_ALPHA = 0x0302,
                           ONE_MINUS_SRC_ALPHA = 0x0303, DST_ALPHA = 0x0304, ONE_MINUS_DST_ALPHA = 0x0305,
                           DST_COLOR = 0x0306, ONE_MINUS_DST_COLOR = 0x0307, SRC_ALPHA_SATURATE = 0x0308;
    }

    // True when the draw order of the particles cannot change the picture: the blend is
    // dst' = dst + src * f(source only) (destination factor ONE, source factor independent of the
    // destination), so each particle adds a term that does not depend on what is already there, and
    // saturating addition of non-negative terms is associative and commutative; and no particle
    // writes depth (a depth write would let an earlier particle reject a later one). Alpha-blended
    // systems (dst = ONE_MINUS_SRC_ALPHA) are order-dependent and must keep the sort.
    inline bool isOrderIndependentBlend(unsigned srcFactor, unsigned dstFactor, bool depthWrite)
    {
        using namespace ParticleSortGL;
        if (depthWrite || dstFactor != ONE)
            return false;
        switch (srcFactor)
        {
            case DST_COLOR:
            case ONE_MINUS_DST_COLOR:
            case DST_ALPHA:
            case ONE_MINUS_DST_ALPHA:
            case SRC_ALPHA_SATURATE: // uses the destination's alpha
                return false;
            default:
                return true;
        }
    }
}

#endif
