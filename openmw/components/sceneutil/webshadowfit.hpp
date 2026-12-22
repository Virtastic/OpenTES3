// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WEBSHADOWFIT_H
#define OPENMW_COMPONENTS_SCENEUTIL_WEBSHADOWFIT_H

// OT3-1415: the web build's view-independent fit of the sun's base shadow ortho (no OSG, so the host
// test in wasm-build/shadowfit-hosttest can drive it).
//
// The shadow camera looks along the light from frustum.center, the centre of the main view's
// frustum. That point moves when the player only TURNS (it lies half the shadow distance in front
// of the eye), so a texel snap taken in coordinates relative to it (the old code) snapped to a grid
// that slid with every degree of yaw: the shadows crawled sub-texel as the camera turned (shadow
// swimming, the maintainer on release 8). The grid has to be anchored to the WORLD: the snap is
// taken on the fit centre's world coordinate along the light's side and up axes (a fixed basis,
// computeShadowCameraSettings), then turned back into frustum.center-relative bounds.
//
// The size is the frustum's bounding sphere (the largest distance from frustum.center to a corner),
// which does not change when the camera turns, unlike the light-space box of the corners; a
// power-of-two ceiling and the caller's grow-only latch absorb what still varies (the scene-bound
// near/far).

#include <algorithm>
#include <cmath>

namespace SceneUtil::WebShadowFit
{
    struct Ortho
    {
        double xMin, xMax, yMin, yMax; // relative to frustum.center, in light side/up units
        double half; // half the width (units)
        double texel; // units per shadow-map texel
    };

    inline double pow2Ceil(double v)
    {
        if (!(v > 0.0))
            return 1.0;
        return std::pow(2.0, std::ceil(std::log2(v)));
    }

    // originSide/originUp: frustum.center's world coordinate along the light's side and up axes.
    // boxCx/boxCy: the centre of the fit box relative to frustum.center.
    // radius: the frustum's bounding-sphere radius. latch: the caller's grow-only half (per view).
    inline Ortho fit(double originSide, double originUp, double boxCx, double boxCy, double radius, double mapRes, double& latch)
    {
        Ortho o;
        // Finding 1398: the latch only grows, so one frame without a real radius would keep it for good.
        double half = radius < 1e9 ? pow2Ceil(radius) : 1.0;
        if (half < latch)
            half = latch;
        else
            latch = half;
        if (!(mapRes >= 1.0))
            mapRes = 1024.0;
        o.half = half;
        o.texel = 2.0 * half / mapRes;
        // Snap in world-anchored light coordinates, then back to frustum.center-relative.
        const double wx = std::floor((originSide + boxCx) / o.texel) * o.texel;
        const double wy = std::floor((originUp + boxCy) / o.texel) * o.texel;
        const double cx = wx - originSide;
        const double cy = wy - originUp;
        o.xMin = cx - half;
        o.xMax = cx + half;
        o.yMin = cy - half;
        o.yMax = cy + half;
        return o;
    }

    // OT3-2128: the near plane of a cascade cropped to the view slice, as NDC of the base ortho (-1: the
    // scene's bound towards the sun). sliceNear: the slice's corner nearest the sun. Desktop GL draws what
    // stands in front of that plane with GL_DEPTH_CLAMP, so a house behind the player still shades the
    // ground before them; WebGL2 and the WebGPU pipelines have no clamp and clip it away, and its shadow
    // came and went as the player turned. So the plane is moved towards the sun by two cells: with the sun
    // 10 degrees up that is a caster 2,800 units high. A 24-bit map still steps by 0.002 units.
    inline double casterNear(double sliceNear, double unitsPerNdc)
    {
        constexpr double reach = 16384.0;
        return std::max(-1.0, sliceNear - reach / unitsPerNdc);
    }
}

#endif
