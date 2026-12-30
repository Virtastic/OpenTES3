// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 1: a frame's values out of OSG (docs/webgpu-engine/PLAN.md): the lamps in reach, while the
// main scene is culled; both frame blocks and the maps of the pass, when our drawable's turn comes. Main thread only.
#pragma once

#include "../gen/gen_frame.hpp"
#include "../wgpu_scene_gen.hpp"

#include <string>

namespace osg
{
    class State;
}
namespace osgUtil
{
    class CullVisitor;
}
namespace SceneUtil
{
    class LightManager;
}

namespace omw::gen
{
    // The lights that today's lists of this camera are chosen from, with today's fade. Inside the scene camera's cull.
    void lampsInReach(osgUtil::CullVisitor&, SceneUtil::LightManager&, std::vector<LightNow>& out);

    struct FrameValues
    {
        float block[kFrameFloats];
        GpuFrameBlock2 block2;
        std::string missing; // names that nothing above our drawable sets (0 in the block, as in WebGL): for the check
    };
    void frameValues(osg::State&, const OmwWgpu::PassConvention&, FrameValues& out);

    // shadowTexture0, shadowTexture1, sky (kPassMapNames), as the old path binds them.
    struct PassMapViews
    {
        WGPUTextureView view[3] = {};
        WGPUSampler smp[3] = {};
    };
    void passMaps(osg::State&, OmwWgpu::GenAccess&, PassMapViews& out);
}
