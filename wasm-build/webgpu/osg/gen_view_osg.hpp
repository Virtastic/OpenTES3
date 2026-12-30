// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part cull: the main view as the view test takes it (gen/gen_cull.hpp), read from OSG's
// cull visitor. Call it where the visitor stands above the scene: in the shadow technique, after the walk of the main
// scene (openmw/components/sceneutil/mwshadowtechnique.cpp, MainSceneWalk).
#pragma once

#include "../gen/gen_types.hpp"

#include <algorithm>

#include <osg/CullingSet>
#include <osg/Viewport>
#include <osgUtil/CullVisitor>

namespace omw::gen
{
    // What the test reads: place, planes, small features, size, and the depth the pass gives it. Formats and flags are the caller's.
    // The planes are the very ones OSG tests with, already in world space, so the culling mode (no near plane in the scene
    // camera) is right without being repeated here.
    inline View viewOf(osgUtil::CullVisitor& cv)
    {
        View v;
        const osg::Matrixd worldToView(*cv.getModelViewMatrix());
        const osg::Matrixd projection(*cv.getProjectionMatrix());
        std::copy(worldToView.ptr(), worldToView.ptr() + 16, v.worldToView);
        std::copy(projection.ptr(), projection.ptr() + 16, v.projection);
        for (double(&plane)[4] : v.planes)
            plane[3] = 1; // none
        const osg::CullingSet& set = cv.getCurrentCullingSet();
        const int mask = set.getCullingMask();
        if (mask & osg::CullingSet::VIEW_FRUSTUM_CULLING)
        {
            int n = 0;
            for (const osg::Plane& plane : set.getFrustum().getPlaneList())
            {
                if (n == 6)
                    break;
                for (int i = 0; i < 4; ++i)
                    v.planes[n][i] = plane[i];
                ++n;
            }
        }
        if (mask & osg::CullingSet::SMALL_FEATURE_CULLING)
            v.smallFeaturePixels = set.getSmallFeatureCullingPixelSize();
        if (const osg::Viewport* viewport = cv.getViewport())
        {
            v.width = static_cast<std::uint32_t>(viewport->width());
            v.height = static_cast<std::uint32_t>(viewport->height());
        }
        return v;
    }
}
