// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild (docs/webgpu-engine/PLAN.md): what the new path's OSG side (osg/gen_*.cpp) asks of today's
// bridge. The implementation is at the end of osg_wgpu_bridge.cpp. Main thread only.
#pragma once

#include "../gen/wg_count.hpp"
#include "../wgpu_scene.hpp"

#include <string>
#include <string_view>
#include <vector>

namespace osg
{
    class Camera;
    class Drawable;
    class RenderInfo;
    class Shader;
    class State;
    class Geometry;
    class Texture;
}

namespace OmwWgpu::GenBridge
{
    // ---- from OSG's objects to today's structs, by the bridge's own functions --------------------------------------------
    const TextureSource* textureSource(const osg::Texture*); // null: nothing in it yet
    // Of a State that StateSets were pushed on and that is never applied: what is on top of its stacks, by OSG's own rules
    // of OVERRIDE and PROTECTED. No GL call is made. (The bridge's glStateOf reads what WAS applied and would find nothing.)
    GlDrawState pushedGlState(const osg::State&);
    const osg::Texture* pushedTexture(const osg::State&, unsigned unit);
    // The name of the baked module: the source as OSG compiles it with the defines pushed on `defines`, rewritten as the
    // State the scene is drawn with rewrites it. Empty before the first frame.
    std::string shaderHash16(const osg::Shader*, osg::State& defines);

    // ---- while the scene pass is drawn, inside the callback of setDrawable() -----------------------------------------------
    // The value of a uniform that the StateSets above our drawable set (the scene root, the shadows, the camera).
    bool stateValue(osg::State&, std::string_view name, UniformValue& out);
    // The engine's projection in the pass's clip space, as every draw of the old path gets it.
    void remapProjection(osg::State&, const PassConvention&, const float (&gl)[16], float (&out)[16]);
    // The texture on the unit that the sampler uniform names; null: none.
    const TextureSource* stateTexture(osg::State&, std::string_view sampler);

    // ---- the frame -----------------------------------------------------------------------------------------------------------
    // `draw` is called when this drawable's turn comes, with the pass of its camera open.
    void setDrawable(const osg::Drawable*, void (*draw)(osg::RenderInfo&));
    // ?wgenshadow=1: `wants` is asked for every camera that draws into a texture before the scene does; if it says yes, `draw` is called in
    // its pass ahead of everything the old path has for it. The pass is then opened (and its map cleared) even with nothing else in it.
    void setStage(bool (*wants)(const osg::Camera&), void (*draw)(osg::RenderInfo&));
    // ?wgen=check: called with what today's path is about to draw a shape with. Never set otherwise.
    using DrawCheck = void (*)(const osg::Camera&, const osg::Geometry&, const DrawInputs&, const GlDrawState&,
        const std::string& vertexHash16, const std::string& fragmentHash16);
    void setDrawCheck(DrawCheck);
    // OT3-2583: is this page counting what a frame draws (?wgcount=1)? Asked once a pass; only then are the shapes listed that the new
    // path drew in the pass of `camera`, and they stand in the same table as today's draws.
    bool counting();
    void countFresh(const osg::Camera& camera, const std::vector<omw::wg::count::Fresh>& shapes);
    // What the scene pass of the frame to come will be made of. False: no post-processor, so it is the canvas.
    bool passSettings(const osg::Camera* sceneCamera, unsigned frameNumber, PostSceneConfig& out);
}

namespace omw::gen
{
    void installGlue(); // osg/gen_glue.cpp
}
