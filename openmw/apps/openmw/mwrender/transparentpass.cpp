// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "transparentpass.hpp"

#include <osg/AlphaFunc>
#include <osg/BlendFunc>
#include <osg/Material>
#include <osg/Texture2D>
#include <osg/Texture2DArray>

#include <osgUtil/RenderStage>

#include <components/debug/debuglog.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/shader/shadermanager.hpp>
#include <components/stereo/multiview.hpp>
#include <components/stereo/stereomanager.hpp>

#include "vismask.hpp"

#ifdef __EMSCRIPTEN__
// OSG's getProcAddress returns null for glBlitFramebuffer on the web, so OSG's extension pointer is
// null there (osg-emscripten.patch, RenderStage's multisample resolve, calls the raw symbol for
// the same reason). Emscripten/WebGL2 exports the raw symbol: the opaque depth copy (OT3-962) calls it.
extern "C" void glBlitFramebuffer(GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLint, GLbitfield, GLenum);
#endif

#ifdef OMW_WEBGPU
// OT3-984: the opt-in WebGPU engine writes the opaque depth itself (wasm-build/webgpu/osg/
// osg_wgpu_bridge.cpp, which defines this): the blit below is raw GL the recording never sees, so
// Tex_OpaqueDepth stayed unwritten there. False when the page runs WebGL2: the GL code runs as before.
namespace MWRender::WebGpu
{
    bool copyOpaqueDepth(osgUtil::RenderBin* bin, osg::RenderInfo& renderInfo, const osg::Texture* target);
}
#endif

namespace MWRender
{
    TransparentDepthBinCallback::TransparentDepthBinCallback(Shader::ShaderManager& shaderManager, bool postPass)
        : mStateSet(new osg::StateSet)
        , mPostPass(postPass)
    {
        osg::ref_ptr<osg::Image> image = new osg::Image;
        image->allocateImage(1, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE);
        image->setColor(osg::Vec4(1, 1, 1, 1), 0, 0);

        osg::ref_ptr<osg::Texture2D> dummyTexture = new osg::Texture2D(image);
        dummyTexture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        dummyTexture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);

        constexpr osg::StateAttribute::OverrideValue modeOff = osg::StateAttribute::OFF | osg::StateAttribute::OVERRIDE;
        constexpr osg::StateAttribute::OverrideValue modeOn = osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE;

        mStateSet->setTextureAttributeAndModes(0, dummyTexture);

        Shader::ShaderManager::DefineMap defines;
        Stereo::shaderStereoDefines(defines);

        mStateSet->setAttributeAndModes(new osg::BlendFunc, modeOff);
        mStateSet->setAttributeAndModes(shaderManager.getProgram("depthclipped", defines), modeOn);
        mStateSet->setAttributeAndModes(new SceneUtil::AutoDepth, modeOn);

        for (unsigned int unit = 1; unit < 8; ++unit)
            mStateSet->setTextureMode(unit, GL_TEXTURE_2D, modeOff);
    }

    void TransparentDepthBinCallback::drawImplementation(
        osgUtil::RenderBin* bin, osg::RenderInfo& renderInfo, osgUtil::RenderLeaf*& previous)
    {
#ifdef __EMSCRIPTEN__
        // OT3-962: WebGL2 copies the opaque depth too. Soft particles and the distortion bin sample
        // Tex_OpaqueDepth (opaqueDepthTex) while the scene FBO is bound, so they cannot read the
        // scene's own depth attachment (a feedback loop): the copy is what they see.
        //
        // This used to return here (since 87923fef), drawing the bin with no copy because the blit
        // "raised GL_INVALID_OPERATION". A headless Chrome WebGL2 probe (2026-11-28) shows the copy
        // is legal as written: FBO_Primary -> FBO_OpaqueDepth, both DEPTH32F_STENCIL8 textures of the
        // same size, GL_NEAREST, raises nothing. WebGL2 raises INVALID_OPERATION only when the READ
        // framebuffer has no depth (the default framebuffer, a colour-only FBO), is the draw
        // framebuffer itself, or has another depth format. So the read side is bound explicitly
        // (before the blit below), and the first copy is checked once: if it still fails, the bin draws
        // as before (latched, logged once) instead of erroring every frame.
        //
        // Not on the web: the transparent post-pass (rendering alpha-clipped transparents into the
        // opaque depth for post-processing). Post-processing reads Tex_Depth on the web
        // (PostProcessor::cull), the whole scene's depth, which is what WebGPU binds; the post-pass
        // would draw every transparent leaf a second time (CPU cost per leaf) and, on WebGPU, be
        // recorded into the scene pass with the depth-only program.
        static int sWebBlitState = 0; // 0 = not checked yet, 1 = the copy works, -1 = it raised
        if (sWebBlitState < 0)
        {
            bin->drawImplementation(renderInfo, previous);
            return;
        }
#endif

        osg::State& state = *renderInfo.getState();
        [[maybe_unused]] osg::GLExtensions* ext = state.get<osg::GLExtensions>();

        bool validFbo = false;
        unsigned int frameId = state.getFrameStamp()->getFrameNumber() % 2;

        const auto& fbo = mFbo[frameId];
        const auto& msaaFbo = mMsaaFbo[frameId];
        const auto& opaqueFbo = mOpaqueFbo[frameId];

        if (bin->getStage()->getMultisampleResolveFramebufferObject()
            && bin->getStage()->getMultisampleResolveFramebufferObject() == fbo)
            validFbo = true;
        else if (bin->getStage()->getFrameBufferObject()
            && (bin->getStage()->getFrameBufferObject() == fbo || bin->getStage()->getFrameBufferObject() == msaaFbo))
            validFbo = true;

        if (!validFbo)
        {
            bin->drawImplementation(renderInfo, previous);
            return;
        }

        const osg::Texture* tex
            = opaqueFbo->getAttachment(osg::FrameBufferObject::BufferComponent::PACKED_DEPTH_STENCIL_BUFFER)
                  .getTexture();

#ifdef OMW_WEBGPU
        // OT3-984: the same point as the blit (after the opaque bins, before this bin's draws), into
        // the same target; the bridge copies only when a draw still to come samples it.
        if (WebGpu::copyOpaqueDepth(bin, renderInfo, tex))
        {
            bin->drawImplementation(renderInfo, previous);
            return; // no transparent post-pass on the web (see the top of this function)
        }
#endif

        if (Stereo::getMultiview())
        {
            if (!mMultiviewResolve[frameId])
            {
                mMultiviewResolve[frameId] = std::make_unique<Stereo::MultiviewFramebufferResolve>(
                    msaaFbo ? msaaFbo : fbo, opaqueFbo, GL_DEPTH_BUFFER_BIT);
            }
            else
            {
                mMultiviewResolve[frameId]->setResolveFbo(opaqueFbo);
                mMultiviewResolve[frameId]->setMsaaFbo(msaaFbo ? msaaFbo : fbo);
            }
            mMultiviewResolve[frameId]->resolveImplementation(state);
        }
        else
        {
#ifdef __EMSCRIPTEN__
            // The read side is the scene FBO this bin draws into (validFbo): bind it explicitly, so
            // the copy never depends on what an earlier callback left on GL_READ_FRAMEBUFFER.
            (msaaFbo ? msaaFbo : fbo)->apply(state, osg::FrameBufferObject::READ_FRAMEBUFFER);
            if (sWebBlitState == 0)
                for (int i = 0; i < 16 && glGetError() != GL_NO_ERROR; ++i)
                {
                }
            opaqueFbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);
            // The raw WebGL2 symbol: OSG's extension pointer for the blit is null on the web ("RuntimeError:
            // null function" in this function, every WebGL2 client's first frame with a transparent object
            // on 3c67c25d).
            ::glBlitFramebuffer(0, 0, tex->getTextureWidth(), tex->getTextureHeight(), 0, 0, tex->getTextureWidth(),
                tex->getTextureHeight(), GL_DEPTH_BUFFER_BIT, GL_NEAREST);
#else
            opaqueFbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);
            ext->glBlitFramebuffer(0, 0, tex->getTextureWidth(), tex->getTextureHeight(), 0, 0, tex->getTextureWidth(),
                tex->getTextureHeight(), GL_DEPTH_BUFFER_BIT, GL_NEAREST);
#endif
#ifdef __EMSCRIPTEN__
            if (sWebBlitState == 0)
            {
                // Once per session: glGetError is a synchronous round trip on WebGL.
                const GLenum err = glGetError();
                sWebBlitState = err == GL_NO_ERROR ? 1 : -1;
                if (err == GL_NO_ERROR)
                    Log(Debug::Info) << "Opaque depth copy: WebGL2 depth blit "
                                     << tex->getTextureWidth() << "x" << tex->getTextureHeight() << " ok";
                else
                    Log(Debug::Warning) << "Opaque depth copy: WebGL2 depth blit raised 0x" << std::hex << err
                                        << std::dec << "; soft particles and the distortion mask read no depth";
            }
#endif
        }

        msaaFbo ? msaaFbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER)
                : fbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);

        // draws scene into primary attachments
        bin->drawImplementation(renderInfo, previous);

#ifdef __EMSCRIPTEN__
        return; // no transparent post-pass on the web (see the top of this function)
#endif

        if (!mPostPass)
            return;

        opaqueFbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);

        // draw transparent post-pass to populate a postprocess friendly depth texture with alpha-clipped geometry

        unsigned int numToPop = previous ? osgUtil::StateGraph::numToPop(previous->_parent) : 0;
        if (numToPop > 1)
            numToPop--;
        unsigned int insertStateSetPosition = state.getStateSetStackSize() - numToPop;

        state.insertStateSet(insertStateSetPosition, mStateSet);
        for (auto rit = bin->getRenderLeafList().begin(); rit != bin->getRenderLeafList().end(); rit++)
        {
            osgUtil::RenderLeaf* rl = *rit;
            const osg::StateSet* ss = rl->_parent->getStateSet();

            if (rl->_drawable->getNodeMask() == Mask_ParticleSystem)
                continue;

            if (ss->getAttribute(osg::StateAttribute::MATERIAL))
            {
                const osg::Material* mat
                    = static_cast<const osg::Material*>(ss->getAttribute(osg::StateAttribute::MATERIAL));
                if (mat->getDiffuse(osg::Material::FRONT).a() < 0.5)
                    continue;
            }

            rl->render(renderInfo, previous);
            previous = rl;
        }
        state.removeStateSet(insertStateSetPosition);

        msaaFbo ? msaaFbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER)
                : fbo->apply(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER);
        state.checkGLErrors("after TransparentDepthBinCallback::drawImplementation");
    }
}
