// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-253 (WG11): MyGUI on the opt-in WebGPU renderer. Included ONLY under OMW_WEBGPU, which
// configure-openmw.sh defines only when OMW_WEBGPU=1 (the opt-in dual-renderer bake); the default
// engine never includes this header, so its build is unchanged.
//
// Two halves, each in the file that can see what it needs:
//   draw()      at the end of myguirendermanager.cpp (it knows the private Drawable): applies the
//               same OSG state per batch as the GL draw and calls drawBatch() for each batch.
//   drawBatch() in wasm-build/webgpu/osg/osg_wgpu_bridge.cpp (linked only by that bake): records
//               the batch as one dynamic draw of the WG6 scene (per-frame vertex ring, pipeline
//               cache, the gui.vert/gui.frag WGSL module, the texture OSG applied on unit 0).
// The bridge calls draw() in place of the drawable's GL drawImplementation once WebGPU runs; a
// WebGL2 boot of the same engine never reaches either.

#ifndef OPENMW_COMPONENTS_MYGUIPLATFORM_MYGUIWEBGPU_H
#define OPENMW_COMPONENTS_MYGUIPLATFORM_MYGUIWEBGPU_H

#include <cstddef>

namespace osg
{
    class Drawable;
    class RenderInfo;
}

namespace MyGUIPlatform::WebGpu
{
    // `drawable` is the GUI's MyGUIPlatform::Drawable; false (nothing drawn) for anything else.
    bool draw(osg::RenderInfo& renderInfo, const osg::Drawable* drawable);

    // One batch: `vertexCount` MyGUI::Vertex (24 bytes each) at `vertices`, drawn as GL_TRIANGLES
    // with the state currently applied to renderInfo's osg::State. `arrayBytes` bounds the read.
    void drawBatch(osg::RenderInfo& renderInfo, const void* vertices, std::size_t vertexCount, std::size_t arrayBytes);
}

#endif
