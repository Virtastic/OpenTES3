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
// taken on the fit centre's coordinate along the light's side and up axes, on a grid that turning
// and walking do not move (Grid below), then turned back into frustum.center-relative bounds.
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

    // Finding 2162 (OT3-1065): where the texel grid lies, one per view. The light's axes turn with the sun, so a grid
    // laid out from the world's zero point, some 72,000 units from Seyda Neen, ran through the ground by two
    // texels a frame in the mean and by 7.6 at noon, and every shadow edge jumped about while the player stood still. The grid
    // turns about the eye instead: each frame it is carried on by the eye's own step along the axes of that
    // frame. With the sun at rest those steps add up to the world coordinate (less a constant), so turning and
    // walking still move the map by whole texels only; and no point is ever exchanged for another, so it never jumps.
    // Vec: the engine's vector of doubles, or the host test's own (a - b, and a * b as the dot product).
    template <class Vec>
    struct Grid
    {
        Vec eye{};
        double side = 0.0, up = 0.0; // the eye's coordinate on the grid
        bool placed = false;

        void follow(const Vec& newEye, const Vec& lightSide, const Vec& lightUp)
        {
            constexpr double farStep = 2048.0;
            const Vec step = newEye - eye;
            if (placed && step * step < farStep * farStep)
            {
                side += step * lightSide;
                up += step * lightUp;
            }
            else
            {
                // The first frame, a door, a teleport, or an eye that was not a number: nothing on the
                // screen has to hold still. Laid out from zero, so that the same place under the same sun
                // gives the same picture whatever came before.
                side = newEye * lightSide;
                up = newEye * lightUp;
                placed = true;
            }
            eye = newEye;
        }
    };

    inline double pow2Ceil(double v)
    {
        if (!(v > 0.0))
            return 1.0;
        return std::pow(2.0, std::ceil(std::log2(v)));
    }

    // OT3-3673: the kept sizes below only grow, and how wide the view is comes from the shape of the window: after a wide and low
    // one (half the screen high) every shadow stayed two to four times as coarse until the page was loaded again. So a resize
    // empties them. kept: the shape (width over height) this view had, 0 before its first frame. Only a change of more than one
    // in a hundred counts: less moves no size, and a picture drawn smaller and rounded to whole pixels is no other window.
    inline bool shapeChanged(double& kept, double shape)
    {
        if (!(shape > 0.0 && shape < 1e9)) // not a number, or a view without a shape
            return false;
        const bool first = !(kept > 0.0);
        if (!first && std::abs(shape / kept - 1.0) <= 0.01)
            return false;
        kept = shape;
        return !first;
    }

    // A kept size, in units, and how many times a view had changed its shape by then.
    struct Kept
    {
        double half = 0.0;
        unsigned int shapes = 0;

        double& at(unsigned int now)
        {
            if (shapes != now)
                half = 0.0;
            shapes = now;
            return half;
        }
    };

    // originSide/originUp: frustum.center's coordinate on the Grid along the light's side and up axes.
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
        // Snap on the grid's coordinates, then back to frustum.center-relative.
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

    // OT3-3500, finding 2173: the size of a cascade cropped to its part of the view (without "web snug fit"): a power of two, grow-only,
    // so that turning does not move the texels. The latch is in units. It was a share of the base map, and that map has another size in
    // every place (a room's is cut to its people): one visit to a room stored "all of it", and outdoors all of it is four times too wide.
    // box: half the slice's box, scale: units to clip space, share: half the crop, the first and the last in the base map's clip space.
    // raised: the split was moved out to the nearest thing in view (webCascadeSplit); such a frame gets its size and stores nothing.
    inline void cropShare(const double (&box)[2], const double (&scale)[2], bool raised, double& latch, double (&share)[2])
    {
        share[0] = share[1] = 1.0;
        const double need = std::max(box[0] / scale[0], box[1] / scale[1]);
        if (!(need > 0.0 && need < 1e9)) // nothing to crop to, or not a number: the whole base map, and nothing is stored
            return;
        // A box as wide as the base map comes out a rounding error above its power of two.
        const double half = std::max(pow2Ceil(need * (1.0 - 1e-9)), latch);
        if (!raised)
            latch = half;
        for (int axis = 0; axis < 2; ++axis) // beyond the base map there are no casters: a room's map stays as fine as it was
            share[axis] = std::min(1.0, half * scale[axis]);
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

    // OT3-3353, [Shadows] "web snug fit": A CASCADE'S MAP NO LARGER THAN ITS SLICE OF THE VIEW NEEDS. Rounded up to a power of
    // two, the map of a slice that needs 1,206 units to each side was 2,048 wide: built-in graphics on high had 2 and 8 units a
    // texel where 1.25 and 5 fit, with the same reach. Here the size is the smallest ball round the slice, in steps of an
    // eighth of an octave: it depends on the lens and the distances only, so turning and walking never change it.
    //
    // A smaller map meets the shader's border: shadows_fragment.glsl takes the near map alone in its inner 70%, mixes it with the
    // next one from there to 90%, and takes what lies past the slice from the near map as well. So here each map gets
    // the casters of everything that is read from it (the old crop keeps those of the slice only: finding 2172).
    // So the near map is left sooner: past about 20 m ahead and 13 m to the side (high), as far as the old one was read (28 to
    // 34 m), a shadow now comes from the far map: 5 units a texel instead of 2 on built-in graphics, 2.5 instead of 1 on high.
    struct ViewRays
    {
        double eye[2]; // light side/up, relative to frustum.center
        double ray[4][2]; // the view's four edges, per unit of depth
        double spread; // the farthest edge from the middle line, per unit of depth
    };

    struct Crop
    {
        double centre[2]; // relative to frustum.center
        double half, texel;
        double lo[2], hi[2]; // the casters it needs, relative to frustum.center
        double nextFrom; // the depth from which the next cascade needs its casters
    };

    // As in shadows_fragment.glsl: 0.05 from the border the map ends, CASCADE_BLEND (0.1) further in it stands alone.
    constexpr double sMapEnds = 1.0 - 2.0 * 0.05;
    constexpr double sMapAlone = 1.0 - 2.0 * (0.05 + 0.1);

    // The smallest ball round the part of a cone between two depths.
    inline double sliceRadius(double spread, double from, double to)
    {
        const double k2 = spread * spread;
        const double middle = std::min(to, 0.5 * (from + to) * (1.0 + k2));
        return std::sqrt((to - middle) * (to - middle) + k2 * to * to);
    }

    // from: 0 for the first cascade (the eye), the nextFrom of the one before for the others. grid: frustum.center on
    // the Grid. latch: grow-only, one per cascade, in units. own: where this cascade ends by the settings alone. With nothing near
    // in view (levitating, or looking up at a far hill) the split moves out to the nearest thing: such a frame gets the size it
    // needs and leaves the latch alone, or the near map would stay that coarse (1.25 units a texel became 3.5) for the session.
    // NOT PROVEN: a third map (only ?shadowmaps=3 asks for one). nextFrom is worked out for a slice that begins at the eye, so it
    // says where the second map's casters begin; where the third's do has neither been worked out nor tested.
    inline Crop snugCrop(const ViewRays& view, double from, double to, bool last, const double (&grid)[2], double mapRes,
        double& latch, double own)
    {
        if (!(mapRes >= 64.0))
            mapRes = 1024.0;
        Crop c;
        double need = sliceRadius(view.spread, from, to) / (1.0 - 4.0 / mapRes); // two texels to spare on each side
        if (!last) // the eye itself is in the part that stands alone
            need = std::max(need, 0.5 * to * std::sqrt(1.0 + view.spread * view.spread) / (sMapAlone - 2.0 / mapRes));
        double half = 1.0;
        if (need > 0.0 && need < 1e9) // finding 1398, as in fit()
        {
            const double step = pow2Ceil(need) / 16.0;
            half = std::ceil(need / step - 1e-9) * step;
        }
        half = std::max(half, latch);
        if (!(to > own + 1.0))
            latch = half;
        c.half = half;
        c.texel = 2.0 * half / mapRes;
        for (int axis = 0; axis < 2; ++axis)
        {
            double lo = 1e30, hi = -1e30;
            for (const auto& ray : view.ray)
                for (const double depth : { from, to })
                {
                    lo = std::min(lo, view.eye[axis] + ray[axis] * depth);
                    hi = std::max(hi, view.eye[axis] + ray[axis] * depth);
                }
            const double middle = 0.5 * (lo + hi);
            c.centre[axis] = std::floor((grid[axis] + middle) / c.texel) * c.texel - grid[axis];
            const double used = last ? 0.0 : sMapEnds * half + c.texel;
            c.lo[axis] = std::min(lo, c.centre[axis] - used);
            c.hi[axis] = std::max(hi, c.centre[axis] + used);
        }
        // Up to this depth all of the slice lies in the part of the map that stands alone, however the light falls: a point
        // at q of the slice's depth is at most to * sqrt(q^2 spread^2 + (1 - q)^2) from the middle of its box.
        const double k = 1.0 + view.spread * view.spread, alone = (sMapAlone * half - c.texel) / to;
        const double root = 1.0 - k * (1.0 - alone * alone);
        c.nextFrom = root > 0.0 ? to * std::min(1.0, (1.0 + std::sqrt(root)) / k) : 0.0;
        return c;
    }
}

#endif
