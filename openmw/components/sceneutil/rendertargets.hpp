// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_RENDERTARGETS_H
#define OPENMW_COMPONENTS_SCENEUTIL_RENDERTARGETS_H

#include <osg/Camera>
#include <osg/RenderInfo>
#include <osg/State>
#include <osg/Texture>

#ifdef OMW_WEBGPU
// (wasm-build/webgpu/osg/osg_wgpu_bridge.cpp defines it; postprocessor.cpp says what it means)
namespace MWRender::WebGpu
{
    bool ownsPicture();
}
#endif

namespace SceneUtil
{
    // OT3-3289 (findings 1682, 1772): osg::FrameBufferObject::apply makes a texture it lacks on whatever texture unit
    // is active and does not tell osg::State, which goes on believing that the unit holds what it bound there. The
    // next draw that wants that texture is given the new target instead. WebGL2 refuses the draw when it draws into
    // that target or the kind of sampler differs; otherwise the picture is wrong and nothing says so. Made here first,
    // through State, the texture is there when the framebuffer asks for it, and State knows what it bound.
    // Only where WebGL2 draws the picture: a WebGPU page has a GL context too, a hidden one that makes no pictures.
    inline void makeTarget([[maybe_unused]] osg::State& state, [[maybe_unused]] const osg::Texture* texture)
    {
#ifdef __EMSCRIPTEN__
#ifdef OMW_WEBGPU
        if (MWRender::WebGpu::ownsPicture())
            return;
#endif
        // (no size yet: OSG's set-up of the camera gives it one, and makes it)
        if (texture && texture->getTextureWidth() > 0 && !texture->getTextureObject(state.getContextID()))
        {
            // State knows the last texture by its bare address: one made where a deleted one was would be skipped.
            state.haveAppliedTextureAttribute(0, osg::StateAttribute::TEXTURE);
            state.applyTextureAttribute(0, texture);
        }
#endif
    }

    // Runs before OSG sets the camera's framebuffer up (RenderStage::draw: the initial callback, then runCameraSetUp).
    class MakeTargetsCallback final : public osg::Camera::DrawCallback
    {
    public:
        void operator()(osg::RenderInfo& renderInfo) const override
        {
            if (const osg::Camera* camera = renderInfo.getCurrentCamera())
                for (const auto& [component, attachment] : camera->getBufferAttachmentMap())
                    makeTarget(*renderInfo.getState(), attachment._texture.get());
        }
    };

    // Finding 3867: OSG gives a camera without a colour target one of its own (IMPLICIT_COLOR_BUFFER_ATTACHMENT). WebGL2
    // refuses every draw of a program that writes no colour while such a target is there, so the depth it was to draw stays
    // empty. For a camera that draws depth alone, before its first frame. Not on a WebGPU page: nothing is refused there.
    inline void depthAlone([[maybe_unused]] osg::Camera& camera)
    {
#ifdef __EMSCRIPTEN__
#ifdef OMW_WEBGPU
        if (MWRender::WebGpu::ownsPicture())
            return;
#endif
        camera.setImplicitBufferAttachmentMask(0, 0);
#endif
    }

    // For every camera that draws into textures. A look at each of them a frame; nothing once they are there.
    inline void makeTargetsBeforeDraw([[maybe_unused]] osg::Camera& camera)
    {
#ifdef __EMSCRIPTEN__
        camera.addInitialDrawCallback(new MakeTargetsCallback);
#endif
    }
}

#endif
