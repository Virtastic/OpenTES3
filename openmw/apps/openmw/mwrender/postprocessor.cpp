// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "postprocessor.hpp"

#include <SDL_opengl_glext.h>
#include <algorithm>
#include <chrono>
#include <thread>

#include <osg/Texture1D>
#include <osg/Texture2D>
#include <osg/Texture2DArray>
#include <osg/Texture2DMultisample>
#include <osg/Texture3D>

#include <components/files/conversion.hpp>
#include <components/misc/pathhelpers.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/misc/strings/lower.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/color.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/nodecallback.hpp>
#include <components/settings/values.hpp>

#include "webscene.hpp"
#include <components/shader/shadermanager.hpp>
#include <components/stereo/multiview.hpp>
#include <components/stereo/stereomanager.hpp>
#include <components/vfs/manager.hpp>
#include <components/vfs/recursivedirectoryiterator.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/windowmanager.hpp"

#include "../mwgui/postprocessorhud.hpp"

#include "distortion.hpp"
#include "pingpongcull.hpp"
#include "renderbin.hpp"
#include "renderingmanager.hpp"
#include "sky.hpp"
#include "transparentpass.hpp"
#include "vismask.hpp"
#include "webrtcaps.hpp"
#include "workpictures.hpp"

#ifdef OMW_WEBGPU
// Finding 1772: true from the moment the page has asked for WebGPU, and for good once its device has run
// (wasm-build/webgpu/osg/osg_wgpu_bridge.cpp defines this). False on a WebGL2 page and when WebGPU never came up.
namespace MWRender::WebGpu
{
    bool ownsPicture();
}
#endif

namespace
{
    struct ResizedCallback : osg::GraphicsContext::ResizedCallback
    {
        ResizedCallback(MWRender::PostProcessor* postProcessor)
            : mPostProcessor(postProcessor)
        {
        }

        void resizedImplementation(osg::GraphicsContext* gc, int x, int y, int width, int height) override
        {
            gc->resizedImplementation(x, y, width, height);

            mPostProcessor->setRenderTargetSize(width, height);
            mPostProcessor->resize();
        }

        MWRender::PostProcessor* mPostProcessor;
    };

#ifdef __EMSCRIPTEN__
    struct MakeTargetsCallback : osg::Camera::DrawCallback
    {
        MakeTargetsCallback(const MWRender::PostProcessor* postProcessor)
            : mPostProcessor(postProcessor)
        {
        }

        void operator()(osg::RenderInfo& renderInfo) const override
        {
            mPostProcessor->makeTargets(*renderInfo.getState());
        }

        const MWRender::PostProcessor* mPostProcessor;
    };
#endif

    class HUDCullCallback : public SceneUtil::NodeCallback<HUDCullCallback, osg::Camera*, osgUtil::CullVisitor*>
    {
    public:
        void operator()(osg::Camera* camera, osgUtil::CullVisitor* cv)
        {
            osg::ref_ptr<osg::StateSet> stateset = new osg::StateSet;
            auto& sm = Stereo::Manager::instance();
            auto* fullViewport = camera->getViewport();
            if (sm.getEye(cv) == Stereo::Eye::Left)
                stateset->setAttributeAndModes(
                    new osg::Viewport(0, 0, fullViewport->width() / 2, fullViewport->height()));
            if (sm.getEye(cv) == Stereo::Eye::Right)
                stateset->setAttributeAndModes(
                    new osg::Viewport(fullViewport->width() / 2, 0, fullViewport->width() / 2, fullViewport->height()));

            cv->pushStateSet(stateset);
            traverse(camera, cv);
            cv->popStateSet();
        }
    };

    enum class Usage
    {
        RENDER_BUFFER,
        TEXTURE,
    };

    static osg::FrameBufferAttachment createFrameBufferAttachmentFromTemplate(
        Usage usage, int width, int height, osg::Texture* textureTemplate, int samples)
    {
        if (usage == Usage::RENDER_BUFFER && !Stereo::getMultiview())
        {
            osg::ref_ptr<osg::RenderBuffer> attachment
                = new osg::RenderBuffer(width, height, textureTemplate->getInternalFormat(), samples);
            return osg::FrameBufferAttachment(attachment);
        }

        auto texture = Stereo::createMultiviewCompatibleTexture(width, height, samples);
        texture->setSourceFormat(textureTemplate->getSourceFormat());
        texture->setSourceType(textureTemplate->getSourceType());
        texture->setInternalFormat(textureTemplate->getInternalFormat());
        texture->setFilter(osg::Texture2D::MIN_FILTER, textureTemplate->getFilter(osg::Texture2D::MIN_FILTER));
        texture->setFilter(osg::Texture2D::MAG_FILTER, textureTemplate->getFilter(osg::Texture2D::MAG_FILTER));
        texture->setWrap(osg::Texture::WRAP_S, textureTemplate->getWrap(osg::Texture2D::WRAP_S));
        texture->setWrap(osg::Texture::WRAP_T, textureTemplate->getWrap(osg::Texture2D::WRAP_T));

        return Stereo::createMultiviewCompatibleAttachment(texture);
    }

    constexpr float DistortionRatio = 0.25;
}

namespace MWRender
{
    PostProcessor::PostProcessor(
        RenderingManager& rendering, osgViewer::Viewer* viewer, osg::Group* rootNode, const VFS::Manager* vfs)
        : osg::Group()
        , mRootNode(rootNode)
        , mHUDCamera(new osg::Camera)
        , mOneSet(WorkPictures::oneSet())
        , mRendering(rendering)
        , mViewer(viewer)
        , mVFS(vfs)
        , mUsePostProcessing(Settings::postProcessing().mEnabled)
        // MSAA real-GPU deep-dive: honor the [Video] antialiasing setting (set via ?aa=N) so
        // hardware MSAA can be validated on real hardware. Paired with the OSG RenderStage
        // color-only multisample-resolve fix + the __omwMsaa readback diagnostic.
        , mSamples(Settings::video().mAntialiasing)
        , mPingPongCull(new PingPongCull(this))
        , mDistortionCallback(new DistortionCallback)
    {
        auto& shaderManager = mRendering.getResourceSystem()->getSceneManager()->getShaderManager();

        std::shared_ptr<LuminanceCalculator> luminanceCalculator = std::make_shared<LuminanceCalculator>(shaderManager);

        mCanvases[0] = new PingPongCanvas(shaderManager, luminanceCalculator);
        if (!mOneSet)
            mCanvases[1] = new PingPongCanvas(shaderManager, luminanceCalculator);

        mHUDCamera->setReferenceFrame(osg::Camera::ABSOLUTE_RF);
        mHUDCamera->setRenderOrder(osg::Camera::POST_RENDER);
        mHUDCamera->setClearColor(osg::Vec4(0.45f, 0.45f, 0.14f, 1.f));
        mHUDCamera->setClearMask(0);
        mHUDCamera->setProjectionMatrix(osg::Matrix::ortho2D(0, 1, 0, 1));
        mHUDCamera->setAllowEventFocus(false);
        mHUDCamera->setViewport(0, 0, mWidth, mHeight);
        mHUDCamera->setNodeMask(Mask_RenderToTexture);
        mHUDCamera->getOrCreateStateSet()->setMode(GL_DEPTH_TEST, osg::StateAttribute::OFF);
        mSunShadow = new SceneUtil::PostSunShadow(*mHUDCamera->getStateSet(), Unit_SunShadow);
        if (Settings::postProcessing().mWebCloudShade)
            mCloudShade = new SceneUtil::PostCloudShade(*mHUDCamera->getStateSet(), Unit_CloudShade);
        mHUDCamera->addChild(mCanvases[0]);
        if (!mOneSet)
            mHUDCamera->addChild(mCanvases[1]);
        mHUDCamera->setCullCallback(new HUDCullCallback);
        mViewer->getCamera()->addCullCallback(mPingPongCull);

        // resolves the multisampled depth buffer and optionally draws an additional depth postpass
        mTransparentDepthPostPass
            = new TransparentDepthBinCallback(mRendering.getResourceSystem()->getSceneManager()->getShaderManager(),
                Settings::postProcessing().mTransparentPostpass);
        osgUtil::RenderBin::getRenderBinPrototype("DepthSortedBin")->setDrawCallback(mTransparentDepthPostPass);

        osg::ref_ptr<osgUtil::RenderBin> distortionRenderBin
            = new osgUtil::RenderBin(osgUtil::RenderBin::SORT_BACK_TO_FRONT);
        // This is silly to have to do, but if nothing is drawn then the drawcallback is never called and the distortion
        // texture will never be cleared
        osg::ref_ptr<osg::Node> dummyNodeToClear = new osg::Node;
        dummyNodeToClear->setCullingActive(false);
        dummyNodeToClear->getOrCreateStateSet()->setRenderBinDetails(RenderBin_Distortion, "Distortion");
        rootNode->addChild(dummyNodeToClear);
        distortionRenderBin->setDrawCallback(mDistortionCallback);
        distortionRenderBin->getStateSet()->setDefine("DISTORTION", "1", osg::StateAttribute::ON);

        // Give the renderbin access to the opaque depth sampler so it can write its occlusion
        // Distorted geometry is drawn with ALWAYS depth function and depths writes disbled.
        const int unitSoftEffect
            = shaderManager.reserveGlobalTextureUnits(Shader::ShaderManager::Slot::OpaqueDepthTexture);
        distortionRenderBin->getStateSet()->addUniform(new osg::Uniform("opaqueDepthTex", unitSoftEffect));

        osgUtil::RenderBin::addRenderBinPrototype("Distortion", distortionRenderBin);

        auto defines = shaderManager.getGlobalDefines();
        defines["distorionRTRatio"] = std::to_string(DistortionRatio);
        shaderManager.setGlobalDefines(defines);

        osg::GraphicsContext* gc = viewer->getCamera()->getGraphicsContext();
        osg::GLExtensions* ext = gc->getState()->get<osg::GLExtensions>();

        // NOTE: mWidth/mHeight must be initialised from the real graphics-context size BEFORE the
        // first createObjectsForFrame() below. Those calls build FBO_Primary (SceneCam) and size its
        // Tex_Scene/Tex_Depth attachments via renderWidth()/renderHeight(). If they run while
        // mWidth/mHeight are still uninitialised, the very first RenderStage::runCameraSetUp() binds a
        // mis-sized/incomplete FBO and logs GL_FRAMEBUFFER_INCOMPLETE_ATTACHMENT (0x8cd6) — harmless on
        // desktop GL but a fatal-looking error on WebGL2. Setting the size here makes frame 1 complete.
        mWidth = gc->getTraits()->width;
        mHeight = gc->getTraits()->height;
        // NOTE (web scene render-scale): the scene camera and its viewport stay at NATIVE canvas
        // size on purpose — MyGUI sizes itself from the master camera, and the scene rasterization
        // extent is instead overridden per-frame at the FBO-binding site (PingPongCull), exactly
        // like the stereo path.
#ifdef __EMSCRIPTEN__
        if (getenv("OPENMW_RS_DEBUG"))
            printf("[rs] PP ctor: canvas=%dx%d scale=%.3f scene=%dx%d\n", mWidth, mHeight,
                static_cast<float>(Settings::video().mInternalRenderScale), renderWidth(), renderHeight());
#endif

        if (!ext->glDisablei && ext->glDisableIndexedEXT)
            ext->glDisablei = ext->glDisableIndexedEXT;

#if defined(ANDROID) || defined(__EMSCRIPTEN__)
        // GLES on Android: glEnablei/glDisablei (indexed draw-buffer color masks) are not
        // exposed, so the pass-normals MRT feature is unavailable. Disable it quietly.
        //
        // WebGL2/emscripten: OES_draw_buffers_indexed makes glDisablei/glColorMaski non-null,
        // so mNormalsSupported would latch true. But the pass-normals attachment (draw buffer 1)
        // is only actually attached when a loaded post-process technique requests normals — and
        // the default chain requests none, so FBO_Primary has ONLY color attachment 0. The
        // ShaderVisitor (shadervisitor.cpp) and SceneManager (scenemanager.cpp) nonetheless
        // decorate transparent/particle StateSets with ColorMaski(1,...) and Disablei(GL_BLEND,1),
        // gated on the *capability* flag, not the runtime attachment count. Desktop GL treats
        // indexed calls to an unattached buffer as harmless no-ops; WebGL2/ANGLE raises
        // GL_INVALID_VALUE and the intended masking/blend-disable fails to land — which knocks out
        // SRC_ALPHA blending for the transparent bin, so alpha-blended smoke/fire particles composite
        // OPAQUELY (a low-alpha dark texel written as a solid black quad — the classic "black square"
        // smoke bug). Force the feature off here so those decorations are never emitted and the
        // transparent bin blends correctly against the single attachment. Pass-normals PP effects
        // (e.g. SSAO-style normals techniques) are not in the default chain, matching Android.
        //
        // OMW_FORCE_NORMALS_RT (QA only): skip this guard to reproduce the pre-fix behaviour and
        // A/B the indexed-blend smoke bug. Never set in normal runs.
        if (getenv("OMW_FORCE_NORMALS_RT") == nullptr)
            ext->glDisablei = nullptr;
#endif

        if (ext->glDisablei)
            mNormalsSupported = true;
        else
            // Info, not Error: on Emscripten we deliberately null glDisablei above (the pass-normals
            // MRT feature is disabled to avoid the WebGL2 indexed-blend bug), so this is expected.
            Log(Debug::Info) << "'glDisablei' unsupported, pass normals will not be available to shaders.";

        mGLSLVersion = static_cast<int>(ext->glslLanguageVersion * 100);
        mUBO = ext->isUniformBufferObjectSupported && mGLSLVersion >= 330;
#ifdef __EMSCRIPTEN__
        // Protective: keep the fx uniform path off the std140 nested-struct UBO on WebGL2. WebGL2 is
        // GLSL ES 3.00 (mGLSLVersion==300) so this is already false, but pin it so a driver reporting
        // a higher glslLanguageVersion can't flip on the `layout(std140) uniform _data { _omw_data
        // omw; }` path (nested struct + bool members), which ANGLE's Metal backend handles poorly.
        // The non-UBO path uses a plain `uniform _omw_data omw;` filled by StateUpdater.
        mUBO = false;
#endif
        mStateUpdater = new Fx::StateUpdater(mUBO);

        createObjectsForFrame(0);
        if (!mOneSet)
            createObjectsForFrame(1);

        populateTechniqueFiles();

        auto distortion = loadTechnique("internal_distortion");
        distortion->setInternal(true);
        distortion->setLocked(true);
        mInternalTechniques.push_back(std::move(distortion));

        addChild(mHUDCamera);
        addChild(mRootNode);

        mViewer->setSceneData(this);
        mViewer->getCamera()->setRenderTargetImplementation(osg::Camera::FRAME_BUFFER_OBJECT);
        mViewer->getCamera()->getGraphicsContext()->setResizedCallback(new ResizedCallback(this));
        mViewer->getCamera()->setUserData(this);
#ifdef __EMSCRIPTEN__
        mViewer->getCamera()->setPreDrawCallback(new MakeTargetsCallback(this));
#endif

        setCullCallback(mStateUpdater);

        if (mUsePostProcessing)
            enable();
    }

    PostProcessor::~PostProcessor()
    {
        if (auto* bin = osgUtil::RenderBin::getRenderBinPrototype("DepthSortedBin"))
            bin->setDrawCallback(nullptr);
    }

    void PostProcessor::resize()
    {
        mHUDCamera->resize(mWidth, mHeight);
        // Master camera stays at canvas size even under the web scene render-scale — the scene
        // rasterization extent is overridden per-frame in PingPongCull (see note in constructor).
        mViewer->getCamera()->resize(mWidth, mHeight);
#ifdef __EMSCRIPTEN__
        if (getenv("OPENMW_RS_DEBUG"))
            printf("[rs] PP resize: canvas=%dx%d scale=%.3f scene=%dx%d\n", mWidth, mHeight,
                static_cast<float>(Settings::video().mInternalRenderScale), renderWidth(), renderHeight());
#endif
        if (Stereo::getStereo())
            Stereo::Manager::instance().screenResolutionChanged();

        size_t frameId = frame() % 2;

        createObjectsForFrame(frameId);

        mRendering.updateProjectionMatrix();
        mRendering.setScreenRes(renderWidth(), renderHeight());

        dirtyTechniques(true);

        mDirty = !mOneSet; // the other set, in the next frame
        mDirtyFrameId = !frameId;
    }

    void PostProcessor::populateTechniqueFiles()
    {
        for (const auto& path : mVFS->getRecursiveDirectoryIterator(Fx::Technique::sSubdir))
        {
            std::string_view fileExt = Misc::getFileExtension(path);
            if (path.parent().parent().empty() && fileExt == Fx::Technique::sExt)
            {
                mTechniqueFiles.emplace(path);
            }
        }
    }

    void PostProcessor::enable()
    {
#ifdef __EMSCRIPTEN__
        // Post-processing on WebGL2/GLES. The historical hard-freeze was the multisample
        // depth->texture resolve (WebGL2 forbids resolving MSAA depth, which PP needs as a
        // sampleable depth texture) plus the HDR luminance float-target path. The GLES port
        // (createObjectsForFrame: PP scene forced single-sample on web; loadChain: HDR float
        // targets gated) makes the base + tonemap/bloom chain safe. The curated chain is now a
        // verified web default, so PP honors the [Post Processing] setting exactly like desktop
        // (the old OPENMW_ENABLE_PP opt-in gate has been removed). The Options-menu toggle works.
        Log(Debug::Info) << "Post-processing enabled (GLES path).";
#endif
        mReload = true;
        mUsePostProcessing = true;
    }

    void PostProcessor::disable()
    {
        mUsePostProcessing = false;
        mRendering.getSkyManager()->setSunglare(true);
    }

    void PostProcessor::traverse(osg::NodeVisitor& nv)
    {
        unsigned frameId = nv.getTraversalNumber() % 2;

        if (nv.getVisitorType() == osg::NodeVisitor::CULL_VISITOR)
            cull(frameId, static_cast<osgUtil::CullVisitor*>(&nv));
        else if (nv.getVisitorType() == osg::NodeVisitor::UPDATE_VISITOR)
            update(frameId);

        osg::Group::traverse(nv);
    }

    bool PostProcessor::cloudShadeDue()
    {
        if (!mCloudShade)
            return false;
        // WebGPU makes a pass ready off the main thread and shows the scene without any effect until it is: better on the way out
        // of a door than when the clouds come.
        constexpr int early = 4;
        if (mCloudShadeFrames < early && mExteriorFlag && !mUnderwater)
        {
            ++mCloudShadeFrames;
            return true;
        }
        return mCloudShade->active();
    }

    void PostProcessor::cull(unsigned frameId, osgUtil::CullVisitor* cv)
    {
        if (const auto& fbo = getFbo(FBO_Intercept, frameId))
        {
            osgUtil::RenderStage* rs = cv->getRenderStage();
            if (rs && rs->getMultisampleResolveFramebufferObject())
                rs->setMultisampleResolveFramebufferObject(fbo);
        }

        PingPongCanvas& canvas = *mCanvases[slot(frameId)];
        const FBOArray& fbos = mFbos[slot(frameId)];

        canvas.setPostProcessing(mUsePostProcessing);
        canvas.setTextureNormals(mNormals ? getTexture(Tex_Normal, frameId) : nullptr);
        canvas.setMask(mUnderwater, mExteriorFlag, cloudShadeDue());
        canvas.setCalculateAvgLum(mHDR);

        canvas.setTextureScene(getTexture(Tex_Scene, frameId));
#ifdef __EMSCRIPTEN__
        // OT3-962: on the web omwfx depth (omw_SamplerDepth) is the scene's whole depth, Tex_Depth,
        // read after the scene stage: what the WebGPU bridge binds (wg_post sourceForUnit
        // kUnitDepth), with depth-writing transparents in it as desktop's transparent post-pass puts
        // alpha-clipped ones into Tex_OpaqueDepth. The web skips that post-pass (transparentpass.cpp);
        // Tex_OpaqueDepth (copied before the transparent bin) stays the soft particles' and the
        // distortion bin's input, which draw while Tex_Depth is attached.
        canvas.setTextureDepth(getTexture(Tex_Depth, frameId));
#else
        canvas.setTextureDepth(getTexture(Tex_OpaqueDepth, frameId));
#endif
        canvas.setTextureDistortion(getTexture(Tex_Distortion, frameId));

        mTransparentDepthPostPass->mFbo[frameId] = fbos[FBO_Primary];
        mTransparentDepthPostPass->mMsaaFbo[frameId] = fbos[FBO_Multisample];
        mTransparentDepthPostPass->mOpaqueFbo[frameId] = fbos[FBO_OpaqueDepth];

        mDistortionCallback->setFBO(fbos[FBO_Distortion], frameId);
        mDistortionCallback->setOriginalFBO(fbos[FBO_Primary], frameId);

        size_t frame = cv->getTraversalNumber();

#ifdef __EMSCRIPTEN__
        // The scene renders at renderWidth/renderHeight (the PingPongCull viewport override), not at
        // the camera viewport — feed the shaders the size they actually rasterize at, or every
        // resolution-dependent effect (SSAO-ish sampling, pixel offsets) is off by the scale factor.
        mStateUpdater->setResolution(
            osg::Vec2f(static_cast<float>(renderWidth()), static_cast<float>(renderHeight())));
#else
        mStateUpdater->setResolution(osg::Vec2f(
            static_cast<float>(cv->getViewport()->width()), static_cast<float>(cv->getViewport()->height())));
#endif

        // per-frame data
        if (frame != mLastFrameNumber)
        {
            mLastFrameNumber = frame;
            auto stamp = cv->getFrameStamp();

            mStateUpdater->setSimulationTime(static_cast<float>(stamp->getSimulationTime()));
            mStateUpdater->setDeltaSimulationTime(static_cast<float>(stamp->getSimulationTime() - mLastSimulationTime));
            // Use a signed int because 'uint' type is not supported in GLSL 120 without extensions
            mStateUpdater->setFrameNumber(static_cast<int>(stamp->getFrameNumber()));
            mLastSimulationTime = stamp->getSimulationTime();

            for (const auto& dispatchNode : canvas.getPasses())
            {
                for (auto& uniform : dispatchNode.mHandle->getUniformMap())
                {
                    if (uniform->getType().has_value() && !uniform->mSamplerType)
                        if (auto* u = dispatchNode.mRootStateSet->getUniform(uniform->mName))
                            uniform->setUniform(u);
                }
            }
        }
    }

    void PostProcessor::updateLiveReload()
    {
        if (!mEnableLiveReload && !mTriggerShaderReload)
            return;

        mTriggerShaderReload = false; // Done only once

        for (auto& technique : mTechniques)
        {
            if (technique->getStatus() == Fx::Technique::Status::File_Not_exists)
                continue;

            const auto lastWriteTime = mVFS->getLastModified(technique->getFileName());
            const bool isDirty = technique->setLastModificationTime(lastWriteTime);

            if (!isDirty)
                continue;

            // TODO: Temporary workaround to avoid conflicts with external programs saving the file, especially
            // problematic on Windows.
            //       If we move to a file watcher using native APIs this should be removed.
            std::this_thread::sleep_for(std::chrono::milliseconds(5));

            if (technique->compile())
                Log(Debug::Info) << "Reloaded technique : " << technique->getFileName();

            mReload = technique->isValid();
        }
    }

    void PostProcessor::setSamples(int samples)
    {
        // Called from RenderingManager::processChangedSettings (Options apply) while a GL context
        // is current, so it's safe to query the sample-count ceiling. The scene renders into
        // FBO_Multisample (created by createObjectsForFrame when mSamples > 1), so changing the
        // sample count + rebuilding those FBOs re-applies MSAA live — no window/context recreation.
        if (samples < 0)
            samples = 0;
        if (samples > 1)
        {
#ifndef GL_MAX_SAMPLES
#define GL_MAX_SAMPLES 0x8D57
#endif
            GLint maxSamples = 0;
            glGetIntegerv(GL_MAX_SAMPLES, &maxSamples);
            if (maxSamples >= 1 && samples > maxSamples)
            {
                Log(Debug::Info) << "Antialiasing " << samples << "x exceeds GL_MAX_SAMPLES ("
                                 << maxSamples << "x); using " << maxSamples << "x.";
                samples = maxSamples;
            }
        }
        if (samples == mSamples)
            return;
        mSamples = samples;
        // Defer the FBO rebuild to update() (UPDATE traversal) — the safe point where resize()
        // already runs — rather than mutating FBOs from inside the settings-apply call.
        mSamplesDirty = true;
    }

    void PostProcessor::reloadIfRequired()
    {
        if (mSamplesDirty)
        {
            mSamplesDirty = false;
            // Rebuild both double-buffered frames' FBOs with the new mSamples. resize() rebuilds
            // the current frame and dirties the other; do both so MSAA changes take on the next
            // frame regardless of which buffer draws first.
            createObjectsForFrame(0);
            if (!mOneSet)
                createObjectsForFrame(1);
            resize();
        }

        if (!mReload)
            return;

        mReload = false;

        loadChain();
        resize();
    }

    void PostProcessor::update(size_t frameId)
    {
        while (!mQueuedTemplates.empty())
        {
            mTemplates.push_back(std::move(mQueuedTemplates.back()));

            mQueuedTemplates.pop_back();
        }

        updateLiveReload();

        reloadIfRequired();

#ifdef __EMSCRIPTEN__
        // Web brightness control: SDL gamma ramps don't exist in a browser, so the Options
        // "Gamma" slider ([Video] gamma) is applied here instead, driving the always-available
        // 'adjustments' technique's uGamma. Re-applied every frame (a trivial CPU-side value
        // store) so it survives chain reloads and technique recompiles without extra plumbing.
        {
            const float gamma = std::max(0.1f, Settings::video().mGamma.get());
            for (auto& technique : mTechniques)
            {
                if (technique && technique->getName() == "adjustments")
                {
                    setUniform(technique, "uGamma", gamma);
                    // OT3-1104: the pass's own 8-bit output gets half a step of noise too, so the
                    // gamma lift fills the dark levels it would otherwise skip ([Shaders] web scene dither).
                    setUniform(technique, "uDither", Settings::shaders().mWebSceneDither.get() ? 1.0f : 0.0f);
                    // OT3-1110: the shoulder's white point (1 = identity, always on an 8-bit scene).
                    setUniform(technique, "uWhite",
                        WebScene::whitePoint(
                            Settings::postProcessing().mWebWhitePoint.get(), WebScene::floatSceneActive()));
                    // OT3-1110 step 2: the filmic curve in place of the shoulder (float scene only).
                    setUniform(technique, "uFilmic",
                        WebScene::filmicMode(
                            WebScene::filmic(Settings::postProcessing().mWebFilmic.get(), WebScene::floatSceneActive()),
                            Settings::postProcessing().mWebLampColour.get()));
                    // OT3-2529: the gamma lift keeps the strength of colours, and noon is dimmed less.
                    const bool dayColour = Settings::postProcessing().mWebDayColour.get();
                    setUniform(technique, "uKeepColour", dayColour ? 1.0f : 0.0f);
                    setUniform(technique, "uKeyStrength", WebScene::keyStrength(dayColour));
                }
                else if (technique && technique->getName() == sEyeAdaptationTechnique)
                {
                    // OT3-1110 step 3: eye adaptation's clamps, in stops.
                    setUniform(technique, "uBrighten", Settings::postProcessing().mWebAdaptationBrighten.get());
                    setUniform(technique, "uDarken", Settings::postProcessing().mWebAdaptationDarken.get());
                    setUniform(technique, "uHigh", WebScene::eyeHigh(Settings::postProcessing().mWebSnowEye.get()));
                }
                else if (technique && technique->getName() == sEdgeAntialiasingTechnique)
                {
                    // OT3-3219: distant leaves and ropes flicker less while one walks.
                    setUniform(technique, "uSubpix", Settings::postProcessing().mWebCalmLeaves.get() ? 0.75f : 0.5f);
                }
            }
        }
#endif

        if (!mOneSet)
        {
            mCanvases[frameId]->setNodeMask(~0u);
            mCanvases[!frameId]->setNodeMask(0);
        }

        if (mDirty && mDirtyFrameId == frameId)
        {
            createObjectsForFrame(frameId);

            mDirty = false;
            mCanvases[frameId]->setPasses(Fx::DispatchArray(mTemplateData));
        }

        if ((mNormalsSupported && mNormals != mPrevNormals) || (mPassLights != mPrevPassLights))
        {
            mPrevNormals = mNormals;
            mPrevPassLights = mPassLights;

            mViewer->stopThreading();

            if (mNormalsSupported)
            {
                auto& shaderManager
                    = MWBase::Environment::get().getResourceSystem()->getSceneManager()->getShaderManager();
                auto defines = shaderManager.getGlobalDefines();
                defines["disableNormals"] = mNormals ? "0" : "1";
                shaderManager.setGlobalDefines(defines);
            }

            mRendering.getLightRoot()->setCollectPPLights(mPassLights);
            mStateUpdater->bindPointLights(mPassLights ? mRendering.getLightRoot()->getPPLightsBuffer() : nullptr);
            mStateUpdater->reset();

            mViewer->startThreading();

            createObjectsForFrame(frameId);

            mDirty = !mOneSet;
            mDirtyFrameId = !frameId;
        }
    }

    void PostProcessor::createObjectsForFrame(size_t frameId)
    {
        frameId = slot(frameId);
        auto& textures = mTextures[frameId];

        int width = renderWidth();
        int height = renderHeight();

#ifdef __EMSCRIPTEN__
        if (getenv("OPENMW_RS_DEBUG"))
            printf("[rs] createObjectsForFrame(%zu): tex=%dx%d\n", frameId, width, height);
#endif

#ifdef __EMSCRIPTEN__
        // WebGL2 forbids resolving a multisampled DEPTH buffer into a texture, and PP needs a
        // sampleable depth texture (opaque depth, soft particles, distortion). Historically the
        // first PP render hung the main thread on exactly this resolve. Render the PP scene
        // SINGLE-SAMPLE so depth goes straight to a texture with no resolve; AA under PP is
        // provided by SSAA (?ss=N supersampling) instead of hardware MSAA.
        const int effectiveSamples = 1;
#else
        const int effectiveSamples = mSamples;
#endif

        for (osg::ref_ptr<osg::Texture>& texture : textures)
        {
            if (!texture)
            {
                if (Stereo::getMultiview())
                    texture = new osg::Texture2DArray;
                else
                    texture = new osg::Texture2D;
            }
            Stereo::setMultiviewCompatibleTextureSize(texture, width, height);
            texture->setSourceFormat(GL_RGBA);
            texture->setSourceType(GL_UNSIGNED_BYTE);
            texture->setInternalFormat(GL_RGBA);
            texture->setFilter(osg::Texture2D::MIN_FILTER, osg::Texture::LINEAR);
            texture->setFilter(osg::Texture2D::MAG_FILTER, osg::Texture::LINEAR);
            texture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
            texture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
            texture->setResizeNonPowerOfTwoHint(false);
            Stereo::setMultiviewCompatibleTextureSize(texture, width, height);
            texture->dirtyTextureObject();
        }

#ifdef __EMSCRIPTEN__
        // WebGL2: unsized GL_RGB/GL_RGBA color attachments can be incomplete (0x8cd6) —
        // notably Tex_Scene (FBO_Primary/SceneCam) failed the FIRST runCameraSetUp because the
        // image-less RTT is initially allocated via glTexImage2D with the unsized format. Force
        // SIZED GL_RGBA8 (color-renderable) on every color target so frame 1's FBO is complete.
        textures[Tex_Scene]->setInternalFormat(GL_RGBA8);
        // OT3-1110: RGBA16F where [Post Processing] web float scene asks for it and the context can
        // render to it (webscene.hpp). WebGL2 rejects RGBA16F with UNSIGNED_BYTE: the source type
        // must be a float type (ripples.cpp hit exactly that). The multisample buffer, when there is
        // one, copies this format (createFrameBufferAttachmentFromTemplate).
        if (WebScene::floatSceneActive())
        {
            textures[Tex_Scene]->setInternalFormat(GL_RGBA16F_ARB);
            textures[Tex_Scene]->setSourceType(GL_HALF_FLOAT);
        }

        textures[Tex_Normal]->setSourceFormat(GL_RGBA);
        textures[Tex_Normal]->setInternalFormat(GL_RGBA8);

        textures[Tex_Distortion]->setSourceFormat(GL_RGBA);
        textures[Tex_Distortion]->setInternalFormat(GL_RGBA8);
#else
        textures[Tex_Normal]->setSourceFormat(GL_RGB);
        textures[Tex_Normal]->setInternalFormat(GL_RGB);

        textures[Tex_Distortion]->setSourceFormat(GL_RGB);
        textures[Tex_Distortion]->setInternalFormat(GL_RGB);
#endif

        Stereo::setMultiviewCompatibleTextureSize(textures[Tex_Distortion], static_cast<int>(width * DistortionRatio),
            static_cast<int>(height * DistortionRatio));
        textures[Tex_Distortion]->dirtyTextureObject();

        auto setupDepth = [](osg::Texture* tex) {
            tex->setSourceFormat(GL_DEPTH_STENCIL_EXT);
            tex->setSourceType(SceneUtil::AutoDepth::depthSourceType());
            tex->setInternalFormat(SceneUtil::AutoDepth::depthInternalFormat());
#ifdef __EMSCRIPTEN__
            // OT3-962: WebGL2 (GLES 3.0 3.8.13) does not filter depth textures: a depth or
            // depth-stencil texture with TEXTURE_COMPARE_MODE NONE and a LINEAR filter is
            // INCOMPLETE, and sampling it returns 0 (the far plane under the web's reverse-Z) at
            // every texel. The loop above gave every target LINEAR, so even a written depth read
            // "far" for omwfx depth and soft particles. Depth is sampled per texel: NEAREST.
            tex->setFilter(osg::Texture::MIN_FILTER, osg::Texture::NEAREST);
            tex->setFilter(osg::Texture::MAG_FILTER, osg::Texture::NEAREST);
#endif
        };

        setupDepth(textures[Tex_Depth]);
        setupDepth(textures[Tex_OpaqueDepth]);
        textures[Tex_OpaqueDepth]->setName("opaqueTexMap");

        auto& fbos = mFbos[frameId];

        fbos[FBO_Primary] = new osg::FrameBufferObject;
        fbos[FBO_Primary]->setAttachment(
            osg::Camera::COLOR_BUFFER0, Stereo::createMultiviewCompatibleAttachment(textures[Tex_Scene]));
        if (mNormals && mNormalsSupported)
            fbos[FBO_Primary]->setAttachment(
                osg::Camera::COLOR_BUFFER1, Stereo::createMultiviewCompatibleAttachment(textures[Tex_Normal]));
        fbos[FBO_Primary]->setAttachment(
            osg::Camera::PACKED_DEPTH_STENCIL_BUFFER, Stereo::createMultiviewCompatibleAttachment(textures[Tex_Depth]));

        fbos[FBO_FirstPerson] = new osg::FrameBufferObject;

        auto fpDepthRb = createFrameBufferAttachmentFromTemplate(
            Usage::RENDER_BUFFER, width, height, textures[Tex_Depth], effectiveSamples);
        fbos[FBO_FirstPerson]->setAttachment(osg::FrameBufferObject::BufferComponent::PACKED_DEPTH_STENCIL_BUFFER,
            osg::FrameBufferAttachment(fpDepthRb));

        if (effectiveSamples > 1)
        {
#ifdef __EMSCRIPTEN__
            // Proof that the chosen MSAA level actually reaches the scene render target: the scene
            // is drawn into this multisample FBO. Logged so 'antialiasing = N' can be confirmed as
            // live in the rendering engine (frame 0 build + on every live setSamples rebuild).
            Log(Debug::Info) << "MSAA: scene render target built with " << mSamples << "x multisampling";
#endif
            fbos[FBO_Multisample] = new osg::FrameBufferObject;
            fbos[FBO_Intercept] = new osg::FrameBufferObject;
            auto colorRB = createFrameBufferAttachmentFromTemplate(
                Usage::RENDER_BUFFER, width, height, textures[Tex_Scene], effectiveSamples);
            if (mNormals && mNormalsSupported)
            {
                auto normalRB = createFrameBufferAttachmentFromTemplate(
                    Usage::RENDER_BUFFER, width, height, textures[Tex_Normal], effectiveSamples);
                fbos[FBO_Multisample]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER1, normalRB);
                fbos[FBO_FirstPerson]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER1, normalRB);
                fbos[FBO_Intercept]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER1,
                    Stereo::createMultiviewCompatibleAttachment(textures[Tex_Normal]));
            }
            auto depthRB = createFrameBufferAttachmentFromTemplate(
                Usage::RENDER_BUFFER, width, height, textures[Tex_Depth], effectiveSamples);
            fbos[FBO_Multisample]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0, colorRB);
            fbos[FBO_Multisample]->setAttachment(
                osg::FrameBufferObject::BufferComponent::PACKED_DEPTH_STENCIL_BUFFER, depthRB);
            fbos[FBO_FirstPerson]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0, colorRB);

            fbos[FBO_Intercept]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0,
                Stereo::createMultiviewCompatibleAttachment(textures[Tex_Scene]));
        }
        else
        {
            fbos[FBO_FirstPerson]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0,
                Stereo::createMultiviewCompatibleAttachment(textures[Tex_Scene]));
            if (mNormals && mNormalsSupported)
                fbos[FBO_FirstPerson]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER1,
                    Stereo::createMultiviewCompatibleAttachment(textures[Tex_Normal]));
        }

        fbos[FBO_OpaqueDepth] = new osg::FrameBufferObject;
        fbos[FBO_OpaqueDepth]->setAttachment(osg::FrameBufferObject::BufferComponent::PACKED_DEPTH_STENCIL_BUFFER,
            Stereo::createMultiviewCompatibleAttachment(textures[Tex_OpaqueDepth]));

        fbos[FBO_Distortion] = new osg::FrameBufferObject;
        fbos[FBO_Distortion]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0,
            Stereo::createMultiviewCompatibleAttachment(textures[Tex_Distortion]));

#ifdef __APPLE__
        if (textures[Tex_OpaqueDepth])
            fbos[FBO_OpaqueDepth]->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER,
                osg::FrameBufferAttachment(new osg::RenderBuffer(textures[Tex_OpaqueDepth]->getTextureWidth(),
                    textures[Tex_OpaqueDepth]->getTextureHeight(), textures[Tex_Scene]->getInternalFormat())));
#endif

        mCanvases[frameId]->dirty();
    }

#ifdef __EMSCRIPTEN__
    // Finding 1772: the scene's targets are thrown away and made anew whenever the chain or the picture's size
    // changes. The first FrameBufferObject::apply after that makes the textures itself, on whatever texture unit is
    // active, and does not tell osg::State: State goes on believing the unit still holds the texture it bound there.
    // The first draws that want that texture are not given it: they sample the target they are drawing into, a
    // feedback loop, which WebGL2 refuses (GL_INVALID_OPERATION, 3 to 5 draws for each change in s1010). So the
    // textures are made here, before the scene's framebuffer is bound, through State, which then knows what it bound.
    // Only where WebGL2 draws the picture: this callback also runs on a WebGPU page, whose GL context is a hidden one.
    void PostProcessor::makeTargets(osg::State& state) const
    {
#ifdef OMW_WEBGPU
        if (WebGpu::ownsPicture())
            return;
#endif
        const auto& textures = mTextures[slot(state.getFrameStamp()->getFrameNumber() % 2)];
        for (const TextureIndex index : { Tex_Scene, Tex_Depth, Tex_OpaqueDepth, Tex_Distortion, Tex_Normal })
        {
            const osg::Texture* texture = textures[index];
            // (OT3-3289: the normals only when an effect asks for them: nothing draws into them otherwise)
            if (index == Tex_Normal && !(mNormals && mNormalsSupported))
                continue;
            if (texture && !texture->getTextureObject(state.getContextID()))
            {
                // (OT3-3289: State would skip a target at the address of a deleted one, as in sceneutil/rendertargets.hpp)
                state.haveAppliedTextureAttribute(0, osg::StateAttribute::TEXTURE);
                state.applyTextureAttribute(0, texture);
            }
        }
    }
#endif

    void PostProcessor::dirtyTechniques(bool dirtyAttachments)
    {
        size_t frameId = frame() % 2;

        mDirty = !mOneSet;
        mDirtyFrameId = !frameId;

        mTemplateData = {};
        mCloudShadeFrames = 0;

        bool sunglare = true;
        mHDR = false;
        mNormals = false;
        mPassLights = false;

        std::vector<Fx::Types::RenderTarget> attachmentsToDirty;

        for (const auto& technique : mTechniques)
        {
            if (!technique->isValid())
                continue;

            if (technique->getGLSLVersion() > mGLSLVersion)
            {
                Log(Debug::Warning) << "Technique " << technique->getName() << " requires GLSL version "
                                    << technique->getGLSLVersion() << " which is unsupported by your hardware.";
                continue;
            }

            Fx::DispatchNode node;

            node.mFlags = technique->getFlags();
            if (technique->getName() == sCloudShadeTechnique)
                node.mFlags |= Fx::Technique::Flag_Cloud_Shade;
            // Not smaa: smoothed before it is enlarged it comes no closer to the true picture (worldedge3672.test.ts).
            node.mAtWorldSize = Settings::postProcessing().mWebWorldEdges && technique->getName() == sEdgeAntialiasingTechnique;

            if (technique->getHDR())
                mHDR = true;

            if (technique->getNormals())
                mNormals = true;

            if (technique->getLights())
                mPassLights = true;

            if (node.mFlags & Fx::Technique::Flag_Disable_SunGlare)
                sunglare = false;

            // required default samplers available to every shader pass
            node.mRootStateSet->addUniform(new osg::Uniform("omw_SamplerLastShader", Unit_LastShader));
            node.mRootStateSet->addUniform(new osg::Uniform("omw_SamplerLastPass", Unit_LastPass));
            node.mRootStateSet->addUniform(new osg::Uniform("omw_SamplerDepth", Unit_Depth));
            node.mRootStateSet->addUniform(new osg::Uniform("omw_SamplerDistortion", Unit_Distortion));

            if (mNormals)
                node.mRootStateSet->addUniform(new osg::Uniform("omw_SamplerNormals", Unit_Normals));

            if (technique->getHDR())
                node.mRootStateSet->addUniform(new osg::Uniform("omw_EyeAdaptation", Unit_EyeAdaptation));

            node.mRootStateSet->addUniform(new osg::Uniform("omw_SamplerDistortion", Unit_Distortion));

            int texUnit = Unit_NextFree;

            // user-defined samplers
            for (const osg::Texture* texture : technique->getTextures())
            {
                if (const auto* tex1D = dynamic_cast<const osg::Texture1D*>(texture))
                    node.mRootStateSet->setTextureAttribute(texUnit, new osg::Texture1D(*tex1D));
                else if (const auto* tex2D = dynamic_cast<const osg::Texture2D*>(texture))
                    node.mRootStateSet->setTextureAttribute(texUnit, new osg::Texture2D(*tex2D));
                else if (const auto* tex3D = dynamic_cast<const osg::Texture3D*>(texture))
                    node.mRootStateSet->setTextureAttribute(texUnit, new osg::Texture3D(*tex3D));

                node.mRootStateSet->addUniform(new osg::Uniform(texture->getName().c_str(), texUnit++));
            }

            // user-defined uniforms
            for (auto& uniform : technique->getUniformMap())
            {
                if (uniform->mSamplerType)
                    continue;

                if (auto type = uniform->getType())
                    uniform->setUniform(node.mRootStateSet->getOrCreateUniform(
                        uniform->mName, *type, static_cast<unsigned>(uniform->getNumElements())));
            }

            for (const auto& pass : technique->getPasses())
            {
                int subTexUnit = texUnit;
                Fx::DispatchNode::SubPass subPass;

                pass->prepareStateSet(subPass.mStateSet, technique->getName());

                node.mHandle = technique;

                if (!pass->getTarget().empty())
                {
                    // FIXME: https://gitlab.com/OpenMW/openmw/-/work_items/9034
                    std::string target = pass->getTarget();
                    auto& renderTarget = technique->getRenderTargetsMap()[target];
                    subPass.mSize = renderTarget.mSize;
                    subPass.mRenderTexture = renderTarget.mTarget;
                    subPass.mMipMap = renderTarget.mMipMap;

                    const auto [w, h] = renderTarget.mSize.get(renderWidth(), renderHeight());
                    subPass.mStateSet->setAttributeAndModes(new osg::Viewport(0, 0, w, h));

                    if (subPass.mMipMap)
                    {
                        subPass.mRenderTexture->setNumMipmapLevels(osg::Image::computeNumberOfMipmapLevels(w, h));
                    }
                    else
                    {
                        subPass.mRenderTexture->setNumMipmapLevels(0);
                    }
                    subPass.mRenderTexture->setTextureSize(w, h);
                    subPass.mRenderTexture->dirtyTextureObject();

                    subPass.mRenderTarget = new osg::FrameBufferObject;
                    subPass.mRenderTarget->setAttachment(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0,
                        osg::FrameBufferAttachment(subPass.mRenderTexture));

                    if (std::find_if(attachmentsToDirty.cbegin(), attachmentsToDirty.cend(),
                            [renderTarget](const auto& rt) { return renderTarget.mTarget == rt.mTarget; })
                        == attachmentsToDirty.cend())
                    {
                        attachmentsToDirty.push_back(Fx::Types::RenderTarget(renderTarget));
                    }
                }

                for (const auto& name : pass->getRenderTargets())
                {
                    if (name.empty())
                    {
                        continue;
                    }

                    auto& renderTarget = technique->getRenderTargetsMap()[name];
                    subPass.mStateSet->setTextureAttribute(subTexUnit, renderTarget.mTarget);
                    subPass.mStateSet->addUniform(new osg::Uniform(name.c_str(), subTexUnit));

                    if (std::find_if(attachmentsToDirty.cbegin(), attachmentsToDirty.cend(),
                            [renderTarget](const auto& rt) { return renderTarget.mTarget == rt.mTarget; })
                        == attachmentsToDirty.cend())
                    {
                        attachmentsToDirty.push_back(Fx::Types::RenderTarget(renderTarget));
                    }
                    subTexUnit++;
                }

                node.mPasses.emplace_back(std::move(subPass));
            }

            node.compile();

            mTemplateData.emplace_back(std::move(node));
        }

        mCanvases[slot(frameId)]->setPasses(Fx::DispatchArray(mTemplateData));

        if (auto hud = MWBase::Environment::get().getWindowManager()->getPostProcessorHud())
            hud->updateTechniques();

        if (mUsePostProcessing)
            mRendering.getSkyManager()->setSunglare(sunglare);

        if (dirtyAttachments)
            mCanvases[slot(frameId)]->setDirtyAttachments(attachmentsToDirty);
    }

    PostProcessor::Status PostProcessor::enableTechnique(
        std::shared_ptr<Fx::Technique> technique, std::optional<int> location)
    {
        if (technique->getLocked() || (location.has_value() && location.value() < 0))
            return Status_Error;

        disableTechnique(technique, false);

        size_t pos = std::min(location.value_or(mTechniques.size()) + mInternalTechniques.size(), mTechniques.size());

        // OT3-1068: the edge anti-aliasing pass stays last: a technique the HUD or Lua turns on
        // goes before it (anti-aliasing works on the finished picture, and a pass after it would
        // bring the jagged edges back).
        if (!mTechniques.empty() && pos == mTechniques.size()
            && isEdgeAntialiasing(mTechniques.back()->getName()) && !isEdgeAntialiasing(technique->getName()))
            --pos;

        mTechniques.insert(mTechniques.begin() + pos, technique);
        dirtyTechniques(Settings::ShaderManager::get().getMode() == Settings::ShaderManager::Mode::Debug);

        return Status_Toggled;
    }

    PostProcessor::Status PostProcessor::disableTechnique(std::shared_ptr<Fx::Technique> technique, bool dirty)
    {
        if (technique->getLocked())
            return Status_Error;

        auto it = std::find(mTechniques.begin(), mTechniques.end(), technique);
        if (it == std::end(mTechniques))
            return Status_Unchanged;

        mTechniques.erase(it);
        if (dirty)
            dirtyTechniques();

        return Status_Toggled;
    }

    // OT3-1822 (web, R6): SSAO and god rays, with their half-size targets, for this session. The saved
    // chain is not touched. OT3-2069: SMAA gives its two full-size targets back the same way, edgeaa takes its place.
    void PostProcessor::dropScreenEffects()
    {
        const auto end = std::remove_if(mTechniques.begin(), mTechniques.end(),
            [](const auto& t) { return t->getName() == "ssao" || t->getName() == "godrays"; });
        const bool smaa = std::any_of(
            mTechniques.begin(), end, [](const auto& t) { return t->getName() == sSmaaTechnique; });
        if (end == mTechniques.end() && !smaa)
            return;
        mTechniques.erase(end, mTechniques.end());
        if (smaa)
        {
            std::erase_if(mTechniques, [](const auto& t) { return isEdgeAntialiasing(t->getName()); });
            mTechniques.push_back(edgeAntialiasingTechnique());
        }
        dirtyTechniques();
    }

    bool PostProcessor::isTechniqueEnabled(const std::shared_ptr<Fx::Technique>& technique) const
    {
        if (auto it = std::find(mTechniques.begin(), mTechniques.end(), technique); it == mTechniques.end())
            return false;

        return technique->isValid();
    }

    std::shared_ptr<Fx::Technique> PostProcessor::loadTechnique(std::string_view name, bool loadNextFrame)
    {
        VFS::Path::Normalized path = Fx::Technique::makeFileName(name);
        return loadTechnique(VFS::Path::NormalizedView(path), loadNextFrame);
    }

    std::shared_ptr<Fx::Technique> PostProcessor::loadTechnique(VFS::Path::NormalizedView path, bool loadNextFrame)
    {
        for (const auto& technique : mTemplates)
            if (technique->getFileName() == path)
                return technique;

        for (const auto& technique : mQueuedTemplates)
            if (technique->getFileName() == path)
                return technique;

        std::string name;
        if (mTechniqueFiles.contains(path))
            name = mVFS->getStem(path);
        else
            name = path.stem();

        auto technique = std::make_shared<Fx::Technique>(*mVFS, *mRendering.getResourceSystem()->getImageManager(),
            path, std::move(name), renderWidth(), renderHeight(), mUBO, mNormalsSupported);

        technique->compile();

        if (technique->getStatus() != Fx::Technique::Status::File_Not_exists)
            technique->setLastModificationTime(mVFS->getLastModified(path));

        if (loadNextFrame)
        {
            mQueuedTemplates.push_back(technique);
            return technique;
        }

        mTemplates.push_back(std::move(technique));

        return mTemplates.back();
    }

    PostProcessor::TechniqueList PostProcessor::getChain()
    {
        return mTechniques;
    }

    void PostProcessor::loadChain()
    {
        mTechniques.clear();

        for (const auto& technique : mInternalTechniques)
        {
            mTechniques.push_back(technique);
        }

#ifdef __EMSCRIPTEN__
        // OT3-1110 step 3: eye adaptation first, on the scene's own values (internal like edgeaa:
        // not in 'chain', never saved), only while the scene renders to a float target.
        {
            const bool adapt = WebScene::eyeAdaptation(
                Settings::postProcessing().mWebEyeAdaptation, WebScene::floatSceneActive());
            if (adapt)
            {
                auto technique = loadTechnique(sEyeAdaptationTechnique);
                technique->setInternal(true);
                mTechniques.push_back(std::move(technique));
            }
            Log(Debug::Info) << "[pp] eye adaptation " << (adapt ? "on" : "off") << ", filmic "
                             << (WebScene::filmic(Settings::postProcessing().mWebFilmic, WebScene::floatSceneActive())
                                        ? "on"
                                        : "off");
        }
        // OT3-1133: contact shadows of the sun, on the scene's own light and so before god rays and bloom
        // (internal like the pass above).
        if (Settings::postProcessing().mWebContactShadows)
        {
            auto technique = loadTechnique(sContactTechnique);
            technique->setInternal(true);
            mTechniques.push_back(std::move(technique));
            Log(Debug::Info) << "[pp] contact shadows on";
        }
        // OT3-1205: the clouds shade the land; the same place in the chain for the same reason.
        if (mCloudShade)
        {
            auto technique = loadTechnique(sCloudShadeTechnique);
            technique->setInternal(true);
            mTechniques.push_back(std::move(technique));
            Log(Debug::Info) << "[pp] cloud shade on";
        }
#endif

        for (const std::string& techniqueName : Settings::postProcessing().mChain.get())
        {
            if (techniqueName.empty())
                continue;

            mTechniques.push_back(loadTechnique(techniqueName));
        }

        // OT3-1068: the edge anti-aliasing pass after the user chain (once, even when the chain
        // names it too), so the web game has anti-aliasing under post-processing.
        if (Settings::postProcessing().mEdgeAntialiasing)
        {
            auto edgeAA = edgeAntialiasingTechnique();
            std::erase_if(mTechniques, [](const auto& t) { return isEdgeAntialiasing(t->getName()); });
#ifdef __EMSCRIPTEN__
            Log(Debug::Info) << "[pp] anti-aliasing pass " << edgeAA->getName(); // OT3-2069
#endif
            mTechniques.push_back(std::move(edgeAA));
        }
#ifdef __EMSCRIPTEN__
        Log(Debug::Info) << "[pp] edge antialiasing "
                         << (Settings::postProcessing().mEdgeAntialiasing ? "on" : "off") << " ("
                         << mTechniques.size() << " techniques)"
                         << (Settings::postProcessing().mWebWorldEdges ? ", at the world's size" : "");
#endif

        dirtyTechniques();
    }

    std::shared_ptr<Fx::Technique> PostProcessor::edgeAntialiasingTechnique()
    {
        // OT3-2069: SMAA in the same slot on the high tier, unless the graphics memory ran out (R6).
        auto technique = loadTechnique(Settings::postProcessing().mWebSmaa && !WebRtCaps::sNoScreenEffects
                ? sSmaaTechnique
                : sEdgeAntialiasingTechnique);
        technique->setInternal(true);
        return technique;
    }

    void PostProcessor::setEdgeAntialiasing(bool enabled)
    {
        auto technique = edgeAntialiasingTechnique();
        if (enabled)
        {
            if (!isTechniqueEnabled(technique))
                enableTechnique(technique);
        }
        else
            disableTechnique(technique);
#ifdef __EMSCRIPTEN__
        Log(Debug::Info) << "[pp] edge antialiasing " << (enabled ? "on" : "off") << " (live)";
#endif
    }

    void PostProcessor::saveChain()
    {
        std::vector<std::string> chain;

        for (const auto& technique : mTechniques)
        {
            if (technique->getDynamic() || technique->getInternal())
                continue;
            chain.push_back(technique->getName());
        }

        Settings::postProcessing().mChain.set(chain);
    }

    void PostProcessor::toggleMode()
    {
        for (auto& technique : mTemplates)
        {
            if (technique->getStatus() == Fx::Technique::Status::File_Not_exists)
                continue;
            technique->compile();
        }

        dirtyTechniques(true);
    }

    void PostProcessor::disableDynamicShaders()
    {
        auto erased = std::erase_if(mTechniques, [](const auto& technique) { return technique->getDynamic(); });

        if (erased)
            dirtyTechniques();
    }

    int PostProcessor::renderWidth() const
    {
        if (Stereo::getStereo())
            return Stereo::Manager::instance().eyeResolution().x();
#ifdef __EMSCRIPTEN__
        // Scene render-scale (web): the whole scene FBO chain (Tex_Scene/Tex_Depth + technique
        // targets) renders at a fraction of the canvas and the final canvas pass (mHUDCamera, still
        // at mWidth/mHeight) upscales it. The GUI is drawn outside this chain at native canvas
        // resolution, so lowering the Options resolution tier never blurs menus/text.
        return std::max(
            1, static_cast<int>(mWidth * Settings::video().mInternalRenderScale * WebRtCaps::sSceneScale + 0.5f));
#else
        return mWidth;
#endif
    }

    int PostProcessor::renderHeight() const
    {
        if (Stereo::getStereo())
            return Stereo::Manager::instance().eyeResolution().y();
#ifdef __EMSCRIPTEN__
        return std::max(
            1, static_cast<int>(mHeight * Settings::video().mInternalRenderScale * WebRtCaps::sSceneScale + 0.5f));
#else
        return mHeight;
#endif
    }

    void PostProcessor::triggerShaderReload()
    {
        mTriggerShaderReload = true;
    }
}
