// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "renderingmanager.hpp"

#include <cstdlib>
#ifdef __EMSCRIPTEN__
#include <cmath>

#include <emscripten.h>
#endif

#include <osg/ClipControl>
#include <osg/ComputeBoundsVisitor>
#include <osg/Group>
#include <osg/Light>
#include <osg/Material>
#include <osg/Matrix>
#include <osg/UserDataContainer>

#include <osgUtil/LineSegmentIntersector>

#include <osgViewer/Viewer>

#include <components/nifosg/matrixtransform.hpp>
#include <components/nifosg/nifloader.hpp>
#include <components/nifosg/plumewind.hpp>

#include <components/debug/debuglog.hpp>

#include <components/stereo/multiview.hpp>
#include <components/stereo/stereomanager.hpp>

#include <components/resource/generatedmaps.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/keyframemanager.hpp>
#include <components/resource/resourcesystem.hpp>

#include <components/shader/removedalphafunc.hpp>
#include <components/nifosg/nifloader.hpp>
#include <components/shader/shadermanager.hpp>

#include <components/settings/values.hpp>

#include "webscene.hpp"
#include "underwaterfar.hpp" // OT3-1340

#include <components/sceneutil/cullsafeboundsvisitor.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/mwshadowtechnique.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/sceneutil/rtt.hpp>
#include <components/sceneutil/shadow.hpp>
#include <components/sceneutil/skycurve.hpp>
#include <components/sceneutil/pbrlite.hpp>
#include <components/sceneutil/pbrmath.hpp>
#include <components/sceneutil/stateupdater.hpp>
#include <components/sceneutil/visitor.hpp>
#include <components/sceneutil/wgen.hpp>
#include <components/sceneutil/workqueue.hpp>
#include <components/sceneutil/writescene.hpp>

#include <components/misc/constants.hpp>

#include <components/terrain/quadtreeworld.hpp>
#include <components/terrain/terraingrid.hpp>

#include <components/esm/util.hpp>
#include <components/esm3/loadacti.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm3/loaddoor.hpp>
#include <components/esm4/loadcell.hpp>

#include <components/debug/debugdraw.hpp>
#include <components/detournavigator/navigator.hpp>
#include <components/detournavigator/navmeshcacheitem.hpp>

#include "../mwworld/cellstore.hpp"
#include "../mwworld/class.hpp"
#include "../mwworld/datetimemanager.hpp" // OT3-1096
#include "../mwworld/timestamp.hpp"
#include "../mwworld/groundcoverstore.hpp"
#include "../mwworld/nightlight.hpp"
#include "../mwworld/scene.hpp"

#include "../mwgui/postprocessorhud.hpp"

#include "../mwmechanics/actorutil.hpp"

#include "../mwbase/environment.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "actorspaths.hpp"
#include "camera.hpp"
#include "effectmanager.hpp"
#include "fogmanager.hpp"
#include "groundcover.hpp"
#include "navmesh.hpp"
#include "npcanimation.hpp"
#include "ownshadow.hpp"
#include "objectpaging.hpp"
#include "pathgrid.hpp"
#include "postprocessor.hpp"
#include "raincover.hpp"
#include "recastmesh.hpp"
#include "screenshotmanager.hpp"
#include "sky.hpp"
#include "terrainstorage.hpp"
#include "util.hpp"
#include "vismask.hpp"
#include "water.hpp"
#include "waterlook.hpp"
#include "webrtcaps.hpp"
#include "windowlights.hpp"

#include <components/sceneutil/webclamps.hpp>

namespace
{
    struct LightManagerUpdateVisitor : public osg::NodeVisitor
    {
        LightManagerUpdateVisitor()
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        {
            setNodeMaskOverride(~0u);
        }

        void apply(osg::Node& node) override
        {
            if (auto* rtt = dynamic_cast<SceneUtil::RTTNode*>(&node))
            {
                for (const auto& [_, vdd] : rtt->getViewDependentDataMap())
                {
                    traverse(*vdd->mCamera.get());
                }
            }

            traverse(node);
        }

        void apply(osg::Group& node) override
        {
            if (auto* lm = dynamic_cast<SceneUtil::LightManager*>(&node))
            {
                lm->processChangedSettings(Settings::shaders().mLightRadiusMultiplier,
                    Settings::shaders().mMaximumLightDistance, Settings::shaders().mLightFadeStart);
                lm->updateMaxLights(Settings::shaders().mMaxLights);
                lm->enableClustered(Settings::shaders().mClusteredLighting);
            }
            traverse(node);
        }
    };
}

#ifdef OMW_WEBGPU
// OT3-2095: the WebGPU engine (wasm-build/webgpu/osg/osg_wgpu_bridge.cpp defines this): the filter or the
// anisotropy of textures it already has was changed in place.
namespace MWRender::WebGpu
{
    void textureFiltersChanged();
}
#endif

namespace MWRender
{
    class PreloadCommonAssetsWorkItem : public SceneUtil::WorkItem
    {
    public:
        PreloadCommonAssetsWorkItem(Resource::ResourceSystem* resourceSystem)
            : mResourceSystem(resourceSystem)
        {
        }

        void doWork() override
        {
            try
            {
                for (const VFS::Path::Normalized& v : mModels)
                    mResourceSystem->getSceneManager()->getTemplate(v);
                for (const VFS::Path::Normalized& v : mTextures)
                    mResourceSystem->getImageManager()->getImage(v);
                for (const VFS::Path::Normalized& v : mKeyframes)
                    mResourceSystem->getKeyframeManager()->get(v);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Failed to preload common assets: " << e.what();
            }
        }

        std::vector<VFS::Path::Normalized> mModels;
        std::vector<VFS::Path::Normalized> mTextures;
        std::vector<VFS::Path::Normalized> mKeyframes;

    private:
        Resource::ResourceSystem* mResourceSystem;
    };

    RenderingManager::RenderingManager(osgViewer::Viewer* viewer, osg::ref_ptr<osg::Group> rootNode,
        Resource::ResourceSystem* resourceSystem, SceneUtil::WorkQueue* workQueue,
        DetourNavigator::Navigator& navigator, const MWWorld::GroundcoverStore& groundcoverStore,
        SceneUtil::UnrefQueue& unrefQueue)
        : mSkyBlending(Settings::fog().mSkyBlending)
        , mViewer(viewer)
        , mRootNode(rootNode)
        , mResourceSystem(resourceSystem)
        , mWorkQueue(workQueue)
        , mNavigator(navigator)
        , mNightEyeFactor(0.f)
        // TODO: Near clip should not need to be bounded like this, but too small values break OSG shadow calculations
        // CPU-side. See issue: #6072
        , mNearClip(Settings::camera().mNearClip)
        , mViewDistance(Settings::camera().mViewingDistance)
        , mFieldOfViewOverridden(false)
        , mFieldOfViewOverride(0.f)
        , mFieldOfView(Settings::camera().mFieldOfView)
        , mFirstPersonFieldOfView(Settings::camera().mFirstPersonFieldOfView)
        , mGroundCoverStore(groundcoverStore)
    {
        bool reverseZ = SceneUtil::AutoDepth::isReversed();

        resourceSystem->getSceneManager()->setParticleSystemMask(MWRender::Mask_ParticleSystem);
        resourceSystem->getSceneManager()->setAutoUseNormalMaps(Settings::shaders().mAutoUseObjectNormalMaps);
        resourceSystem->getSceneManager()->setNormalMapPattern(Settings::shaders().mNormalMapPattern);
        resourceSystem->getSceneManager()->setNormalHeightMapPattern(Settings::shaders().mNormalHeightMapPattern);
        resourceSystem->getSceneManager()->setAutoUseSpecularMaps(Settings::shaders().mAutoUseObjectSpecularMaps);
        resourceSystem->getSceneManager()->setSpecularMapPattern(Settings::shaders().mSpecularMapPattern);
        resourceSystem->getSceneManager()->setConvertAlphaTestToAlphaToCoverage(shouldConvertAlphaTestToAlphaToCoverage());
        // OT3-1181/1199/1313: PBR-lite. The material uniforms per texture class, the define below, and
        // the NIF sphere maps x2.5 (M3), all read at startup.
        resourceSystem->getSceneManager()->setPbrLite(Settings::shaders().mPbrLite, Settings::shaders().mPbrPainted);
        NifOsg::MatrixTransform::setSkipBare(Settings::shaders().mWebSkipBareBones); // OT3-2646
        resourceSystem->getSceneManager()->setWindSway(Settings::shaders().mWebWindSway); // OT3-1253
        resourceSystem->getSceneManager()->setSelfGrain(
            Settings::shaders().mWebSelfGrain, Settings::shaders().mWebFarGrain); // OT3-2213, OT3-3650
        resourceSystem->getSceneManager()->setWhiteWater(Settings::shaders().mWebWhiteWater); // OT3-1264
        NifOsg::Loader::setEnvMapScale(Settings::shaders().mPbrLite ? SceneUtil::Pbr::kEnvMapScale : 1.f);
#ifdef __EMSCRIPTEN__
        // OT3-1157: normal (and gloss) maps generated in idle time from the player's own diffuse
        // textures, through the auto-use lookups above. Web only (the sim peer is native and draws
        // nothing) and only where auto-use is on; off by default (the page's ?gennormals=).
        if (Settings::shaders().mWebGeneratedNormalMaps > 0
            && (Settings::shaders().mAutoUseObjectNormalMaps || Settings::shaders().mAutoUseTerrainNormalMaps))
        {
            Resource::GeneratedMaps::Config config;
            config.mLevel = Settings::shaders().mWebGeneratedNormalMaps;
            config.mBudgetBytes = static_cast<std::size_t>(Settings::shaders().mWebGeneratedMapsBudget) << 20;
            config.mFrameMsTarget = Settings::shaders().mWebGeneratedMapsFrameMs;
            config.mPainted = Settings::shaders().mPbrPainted;
            config.mOldRelief = !Settings::shaders().mWebNewRelief;
            config.mNormalPattern = Settings::shaders().mNormalMapPattern;
            config.mSpecularPattern = Settings::shaders().mSpecularMapPattern;
            Resource::ImageManager* imageManager = resourceSystem->getImageManager();
            auto maps = std::make_shared<Resource::GeneratedMaps>(resourceSystem->getVFS(), std::move(config),
                [imageManager](VFS::Path::NormalizedView path) -> osg::ref_ptr<osg::Image> {
                    // Finding 1350: no map from the warning picture of a file cut off mid-read (it would be kept for
                    // the session), and no read of it here, which the game would wait for.
                    if (imageManager->isCutOff(path))
                        return nullptr;
                    osg::ref_ptr<osg::Image> image = imageManager->getImage(path);
                    return imageManager->isCutOff(path) ? nullptr : image;
                });
            mGeneratedMaps = maps.get();
            imageManager->setGeneratedMaps(std::move(maps));
            Log(Debug::Info) << "Generated normal maps: level " << mGeneratedMaps->level() << ", budget "
                             << Settings::shaders().mWebGeneratedMapsBudget << " MB";
        }
#endif
        resourceSystem->getSceneManager()->setAdjustCoverageForAlphaTest(
            Settings::shaders().mAdjustCoverageForAlphaTest);

        // OT3-2413 (finding 1320): the web build draws each frame before the next update (SingleThreaded, engine.cpp).
#ifdef __EMSCRIPTEN__
        const bool stableSceneState = Settings::shaders().mWebStableSceneState;
#else
        const bool stableSceneState = false;
#endif

        // Let LightManager choose which backend to use based on our hint.
        // Ultimately dependent on support for various OpenGL extensions.
        osg::ref_ptr<SceneUtil::LightManager> sceneRoot = new SceneUtil::LightManager(
            SceneUtil::LightSettings{
                .mClusteredLighting = Settings::shaders().mClusteredLighting,
                .mMaxLights = Settings::shaders().mMaxLights,
                .mMaximumLightDistance = Settings::shaders().mMaximumLightDistance,
                .mLightFadeStart = Settings::shaders().mLightFadeStart,
                .mLightRadiusMultiplier = Settings::shaders().mLightRadiusMultiplier,
                .mStableLightSets = Settings::shaders().mWebStableLightSets,
                .mSingleBuffered = stableSceneState,
            },
            resourceSystem);

        resourceSystem->getSceneManager()->setSupportsClusteredLighting(sceneRoot->isClusteredSupported());

        // Sync clustered lighting setting so it's more intuitive when viewed in the in-game setting panel
        Settings::shaders().mClusteredLighting.set(sceneRoot->getClusteredLighting());

        sceneRoot->setLightingMask(Mask_Lighting);
        mSceneRoot = sceneRoot;
        sceneRoot->setNodeMask(Mask_Scene);
        sceneRoot->setName("Scene Root");

        int shadowCastingTraversalMask = Mask_Scene;
        if (Settings::shadows().mActorShadows)
            shadowCastingTraversalMask |= Mask_Actor;
        if (Settings::shadows().mPlayerShadows)
            shadowCastingTraversalMask |= Mask_Player;

        int indoorShadowCastingTraversalMask = shadowCastingTraversalMask;
        if (Settings::shadows().mObjectShadows)
            shadowCastingTraversalMask |= (Mask_Object | Mask_Static | Mask_Claimed);
        if (Settings::shadows().mTerrainShadows)
            shadowCastingTraversalMask |= Mask_Terrain;

        mShadowManager = std::make_unique<SceneUtil::ShadowManager>(sceneRoot, mRootNode, shadowCastingTraversalMask,
            indoorShadowCastingTraversalMask, Mask_Terrain | Mask_Object | Mask_Static, Settings::shadows(),
            mResourceSystem->getSceneManager()->getShaderManager());

        Shader::ShaderManager::DefineMap globalDefines = Shader::getDefaultDefines();
        Shader::ShaderManager::DefineMap shadowDefines = mShadowManager->getShadowDefines(Settings::shadows());
        Shader::ShaderManager::DefineMap lightDefines = sceneRoot->getLightDefines();

        for (auto itr = shadowDefines.begin(); itr != shadowDefines.end(); itr++)
            globalDefines[itr->first] = itr->second;

        globalDefines["forcePPL"] = Settings::shaders().mForcePerPixelLighting ? "1" : "0";
        globalDefines["clamp"] = Settings::shaders().mClampLighting ? "1" : "0";
        // OT3-1188 FL1: particles keep the 0..1 clamp when "clamp lighting" is off (lib/light/clamp.glsl).
        globalDefines["webParticleClamp"] = Settings::shaders().mWebParticleClamp ? "1" : "0";
        globalDefines["preLightEnv"] = Settings::shaders().mApplyLightingToEnvironmentMaps ? "1" : "0";
        globalDefines["classicFalloff"] = Settings::shaders().mClassicFalloff ? "1" : "0";
        const bool exponentialFog = Settings::fog().mExponentialFog;
        globalDefines["radialFog"] = (exponentialFog || Settings::fog().mRadialFog) ? "1" : "0";
        globalDefines["exponentialFog"] = exponentialFog ? "1" : "0";
        globalDefines["skyBlending"] = mSkyBlending ? "1" : "0";
        globalDefines["particlePointLighting"] = Settings::shaders().mParticlePointLighting ? "1" : "0";
        globalDefines["weatherLight"] = Settings::shaders().mWeatherLight ? "1" : "0"; // OT3-1175 (O1)

        for (auto itr = lightDefines.begin(); itr != lightDefines.end(); itr++)
            globalDefines[itr->first] = itr->second;

        // Refactor this at some point - most shaders don't care about these defines
        const float groundcoverDistance = Settings::groundcover().mRenderingDistance;
        globalDefines["groundcoverFadeStart"] = std::to_string(groundcoverDistance * 0.9f);
        globalDefines["groundcoverFadeEnd"] = std::to_string(groundcoverDistance);
        globalDefines["groundcoverStompMode"] = std::to_string(Settings::groundcover().mStompMode);
        globalDefines["groundcoverStompIntensity"] = std::to_string(Settings::groundcover().mStompIntensity);

        globalDefines["reverseZ"] = reverseZ ? "1" : "0";
        // OT3-1199: PBR-lite shading (lib/light/pbrlite.glsl); its parts are uniforms (updatePbrLite).
        globalDefines["pbrLite"] = Settings::shaders().mPbrLite ? "1" : "0";
        // OT3-1238: a define, so that no shader names the map of the roofs while ?dryroof=1 is off.
        globalDefines["dryRoofs"] = Settings::shaders().mPbrLite && Settings::shaders().mWebDryUnderRoofs ? "1" : "0";

#ifdef __EMSCRIPTEN__
        globalDefines["useGLES"] = "1";
        // OT3-1104: dither the 8-bit scene write (lib/util/dither.glsl, [Shaders] web scene dither).
        // OT3-1110: off when the scene renders to RGBA16F (webscene.hpp): the float target keeps the levels.
        globalDefines["sceneDither"]
            = WebScene::sceneDither(Settings::shaders().mWebSceneDither, WebScene::floatSceneActive()) ? "1" : "0";
#else
        globalDefines["useGLES"] = "0";
        globalDefines["sceneDither"] = "0";
#endif

        // It is unnecessary to stop/start the viewer as no frames are being rendered yet.
        mResourceSystem->getSceneManager()->getShaderManager().setGlobalDefines(globalDefines);

        mNavMesh = std::make_unique<NavMesh>(mRootNode, mWorkQueue, Settings::navigator().mEnableNavMeshRender,
            Settings::navigator().mNavMeshRenderMode);
        mActorsPaths = std::make_unique<ActorsPaths>(mRootNode, Settings::navigator().mEnableAgentsPathsRender);
        mRecastMesh = std::make_unique<RecastMesh>(mRootNode, Settings::navigator().mEnableRecastMeshRender);
        mPathgrid = std::make_unique<Pathgrid>(mRootNode);

        mObjects = std::make_unique<Objects>(mResourceSystem, sceneRoot, unrefQueue);

        // The incremental compile operation precompiles GL objects (VBOs/textures/programs)
        // for preloaded cells under a per-frame time budget instead of stalling at first draw.
        // Under emscripten the viewer is SingleThreaded, so ICO runs on the main (= GL) thread
        // during the frame — safe. (An earlier port phase disabled it because a threaded viewer
        // proxied glBufferData to a null GL thread; that no longer applies.)
        // OPENMW_DONT_PRECOMPILE=1 opts back out.
        if (getenv("OPENMW_DONT_PRECOMPILE") == nullptr)
        {
            osg::ref_ptr<osgUtil::IncrementalCompileOperation> ico = new osgUtil::IncrementalCompileOperation;
            ico->setTargetFrameRate(Settings::cells().mTargetFramerate);
#ifdef __EMSCRIPTEN__
            // The default ICO budget defers compiling subgraphs that enter the view frustum, so on a
            // SingleThreaded (main-thread GL) emscripten viewer, objects revealed by a camera TURN
            // "pop in" a few frames late — and only on the leading edge (trailing-edge objects were
            // already compiled). Raise the budget hard so entering objects compile within the same
            // frame they're needed: keeps ICO's exterior-streaming smoothing but kills the pop-in.
            ico->setMaximumNumOfObjectsToCompilePerFrame(1000);
            ico->setMinimumTimeAvailableForGLCompileAndDeletePerFrame(0.004); // ~1/4 of a 60fps frame
#endif
            mViewer->setIncrementalCompileOperation(ico);
        }

        mDebugDraw = new Debug::DebugDrawer(mResourceSystem->getSceneManager()->getShaderManager());
        mDebugDraw->setNodeMask(Mask_Debug);
        sceneRoot->addChild(mDebugDraw);

        mResourceSystem->getSceneManager()->setIncrementalCompileOperation(mViewer->getIncrementalCompileOperation());

        mEffectManager = std::make_unique<EffectManager>(sceneRoot, mResourceSystem);

        const std::string& normalMapPattern = Settings::shaders().mNormalMapPattern;
        const std::string& heightMapPattern = Settings::shaders().mNormalHeightMapPattern;
        const std::string& specularMapPattern = Settings::shaders().mTerrainSpecularMapPattern;
        const bool useTerrainNormalMaps = Settings::shaders().mAutoUseTerrainNormalMaps;
        const bool useTerrainSpecularMaps = Settings::shaders().mAutoUseTerrainSpecularMaps;

        mTerrainStorage = std::make_unique<TerrainStorage>(mResourceSystem, normalMapPattern, heightMapPattern,
            useTerrainNormalMaps, specularMapPattern, useTerrainSpecularMaps);
        if (useTerrainNormalMaps)
            mTerrainStorage->setGeneratedMaps(mGeneratedMaps); // OT3-1157 (null unless generated maps are on)

        WorldspaceChunkMgr& chunkMgr = getWorldspaceChunkMgr(ESM::Cell::sDefaultWorldspaceId);
        mTerrain = chunkMgr.mTerrain.get();
        mGroundcover = chunkMgr.mGroundcover.get();
        mObjectPaging = chunkMgr.mObjectPaging.get();

        mStateUpdater = new SceneUtil::StateUpdater();
        mStateUpdater->setSingleBuffered(stableSceneState);
        sceneRoot->addUpdateCallback(mStateUpdater);

        mSharedUniformStateUpdater = new SceneUtil::SharedUniformStateUpdater(Settings::fog().mSkyBlendingStart);
        mSharedUniformStateUpdater->setSingleBuffered(stableSceneState);
        rootNode->addUpdateCallback(mSharedUniformStateUpdater);
        mShadowManager->setSingleBuffered(stableSceneState);

        mPerViewUniformStateUpdater = new SceneUtil::PerViewUniformStateUpdater(mResourceSystem->getSceneManager(),
            mResourceSystem->getSceneManager()->getShaderManager().reserveGlobalTextureUnits(
                Shader::ShaderManager::Slot::OpaqueDepthTexture));
        rootNode->addCullCallback(mPerViewUniformStateUpdater);

        if (Settings::shaders().mPbrLite && Settings::shaders().mWebDryUnderRoofs) // OT3-1238, ?dryroof=1: as the define dryRoofs
        {
            mRainCover = std::make_unique<RainCover>();
            const int unit = mResourceSystem->getSceneManager()->getShaderManager().reserveGlobalTextureUnits(
                Shader::ShaderManager::Slot::RainCover);
            // The root, not the scene root: the figure in the inventory is drawn with the same shaders.
            rootNode->getOrCreateStateSet()->setTextureAttribute(unit, mRainCover->texture());
            rootNode->getOrCreateStateSet()->addUniform(new osg::Uniform("wetCoverMap", unit));
        }

        mPostProcessor = new PostProcessor(*this, viewer, mRootNode, resourceSystem->getVFS());
        mShadowManager->setPostSunShadow(mPostProcessor->getSunShadow()); // OT3-2420
        resourceSystem->getSceneManager()->setOpaqueDepthTex(
            mPostProcessor->getTexture(PostProcessor::Tex_OpaqueDepth, 0),
            mPostProcessor->getTexture(PostProcessor::Tex_OpaqueDepth, 1));
        resourceSystem->getSceneManager()->setSupportsNormalsRT(mPostProcessor->getSupportsNormalsRT());
        resourceSystem->getSceneManager()->setWeatherParticleOcclusion(Settings::shaders().mWeatherParticleOcclusion);

        // water goes after terrain for correct waterculling order
        mWater = std::make_unique<Water>(
            sceneRoot->getParent(0), sceneRoot, mResourceSystem, mViewer->getIncrementalCompileOperation());

        mCamera = std::make_unique<Camera>(mViewer->getCamera());

        mScreenshotManager = std::make_unique<ScreenshotManager>(viewer);

        mViewer->setLightingMode(osgViewer::View::NO_LIGHT);

        osg::ref_ptr<osg::LightSource> source = new osg::LightSource;
        source->setNodeMask(Mask_Lighting);
        mSunLight = new osg::Light;
        source->setLight(mSunLight);
#ifdef __EMSCRIPTEN__
        // The weather system overwrites these every frame once the sim is unpaused. But during
        // paused states (notably the new-game character-generation flow), the sun would stay at
        // (0,0,0), making all scene geometry render solid black behind the menus. Seed a neutral
        // daylight default so the world is legible before/while the weather system takes over.
        mSunLight->setDiffuse(osg::Vec4f(0.6f, 0.6f, 0.6f, 1));
        mSunLight->setAmbient(osg::Vec4f(0.4f, 0.4f, 0.4f, 1));
        mSunLight->setSpecular(osg::Vec4f(0, 0, 0, 0));
#else
        mSunLight->setDiffuse(osg::Vec4f(0, 0, 0, 1));
        mSunLight->setAmbient(osg::Vec4f(0, 0, 0, 1));
        mSunLight->setSpecular(osg::Vec4f(0, 0, 0, 0));
#endif
        mSunLight->setConstantAttenuation(1.f);
        sceneRoot->setSunlight(mSunLight);
        sceneRoot->addChild(source);
        if (auto* wgen = SceneUtil::WGen::hooks()) // OT3-2587
            wgen->sceneMade(*sceneRoot);

        sceneRoot->getOrCreateStateSet()->setMode(GL_CULL_FACE, osg::StateAttribute::ON);
        sceneRoot->getOrCreateStateSet()->setMode(GL_NORMALIZE, osg::StateAttribute::ON);
        osg::ref_ptr<osg::Material> defaultMat(new osg::Material);
        defaultMat->setColorMode(osg::Material::OFF);
        defaultMat->setAmbient(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        defaultMat->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        defaultMat->setSpecular(osg::Material::FRONT_AND_BACK, osg::Vec4f(0.f, 0.f, 0.f, 0.f));
        sceneRoot->getOrCreateStateSet()->setAttribute(defaultMat);
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("emissiveMult", 1.f));
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("specStrength", 1.f));
        // OT3-1065 C1 (r2): 0 everywhere = off; NPC skin parts and flesh creatures override it
        // (MWRender::setSkinAmount, only while [Shaders] actor skin is on). No define: a uniform branch
        // in objects.frag, so the switch adds no WebGPU permutation (pass 278).
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("skinAmount", 0.f));
        // OT3-2213: 0 = no grain; the shader visitor (objects) and terrain/material.cpp (ground) set the others.
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("selfGrain", 0.f));
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("layerGrain", osg::Vec4f()));
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("whiteWater", 0.f)); // OT3-1264: as selfGrain
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("ghostLook", osg::Vec2f(0.f, 1.f)));
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("flameBreath", 0.f)); // OT3-1240: a lamp sets it on its flames
        // OT3-1245: 0 = no lamp behind this pane; WindowLights sets the others.
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("windowGlow", osg::Vec3f()));
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("distortionStrength", 0.f));
        // OT3-1185: the first-person root overrides it (NpcAnimation::setRenderBin); every other draw
        // with the objects shader must get (0, 0) back, or a program shared with the arms keeps their value.
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("viewmodelDepth", osg::Vec2f(0.f, 0.f)));
        sceneRoot->getOrCreateStateSet()->addUniform(new osg::Uniform("viewmodelShade", 0.f)); // OT3-1211, likewise

        resourceSystem->getSceneManager()->setUpNormalsRTForStateSet(sceneRoot->getOrCreateStateSet(), true);

        mFog = std::make_unique<FogManager>();

        mSky = std::make_unique<SkyManager>(
            sceneRoot, mRootNode, mViewer->getCamera(), resourceSystem->getSceneManager(), mSkyBlending);
        if (mSkyBlending)
        {
            int skyTextureUnit = mResourceSystem->getSceneManager()->getShaderManager().reserveGlobalTextureUnits(
                Shader::ShaderManager::Slot::SkyTexture);
            mPerViewUniformStateUpdater->enableSkyRTT(skyTextureUnit, mSky->getSkyRTT());
        }

        osg::Camera::CullingMode cullingMode = osg::Camera::DEFAULT_CULLING | osg::Camera::FAR_PLANE_CULLING;

        if (!Settings::camera().mSmallFeatureCulling)
            cullingMode &= ~(osg::CullStack::SMALL_FEATURE_CULLING);
        else
        {
            mViewer->getCamera()->setSmallFeatureCullingPixelSize(Settings::camera().mSmallFeatureCullingPixelSize);
            cullingMode |= osg::CullStack::SMALL_FEATURE_CULLING;
        }

        mViewer->getCamera()->setComputeNearFarMode(osg::Camera::DO_NOT_COMPUTE_NEAR_FAR);
        mViewer->getCamera()->setCullingMode(cullingMode);
        mViewer->getCamera()->setName(Constants::SceneCamera);

        auto mask = ~(Mask_UpdateVisitor | Mask_SimpleWater);
        MWBase::Environment::get().getWindowManager()->setCullMask(mask);
        NifOsg::Loader::setHiddenNodeMask(Mask_UpdateVisitor);
        NifOsg::Loader::setIntersectionDisabledNodeMask(Mask_Effect);
        NifOsg::Loader::setSoftEffectEnabled(Settings::shaders().mSoftParticles);
#ifdef __EMSCRIPTEN__
        SceneUtil::setFlameGlow(Settings::shaders().mWebFlameGlow && Settings::shaders().mWebParticleClamp
            && WebScene::filmic(Settings::postProcessing().mWebFilmic, WebScene::floatSceneActive()));
#endif
        Nif::Reader::setLoadUnsupportedFiles(Settings::models().mLoadUnsupportedNifFiles);

        mStateUpdater->setFogEnd(mViewDistance);

        // Hopefully, anything genuinely requiring the default alpha func of GL_ALWAYS explicitly sets it
        mRootNode->getOrCreateStateSet()->setAttribute(Shader::RemovedAlphaFunc::getInstance(GL_ALWAYS));
        // The transparent renderbin sets alpha testing on because that was faster on old GPUs. It's now slower and
        // breaks things.
        mRootNode->getOrCreateStateSet()->setMode(GL_ALPHA_TEST, osg::StateAttribute::OFF);

#ifdef __EMSCRIPTEN__
        // GLES water clip (see @useGLES in objects.vert / water.cpp): the reflection/refraction RTT
        // cameras publish a per-frame `clipPlane` uniform and the scene shaders discard fragments on
        // the wrong side of it. Those cameras are DESCENDANTS of mRootNode, so a neutral clipPlane
        // here is the default for the MAIN pass (dot()+w == 0 -> nothing discarded) while each RTT
        // camera overrides it with its real plane for the reflection/refraction render. Without this
        // default the main pass inherits the STALE value last set by the RTT cameras and discards all
        // above-water geometry — the scene collapses to just water + sky + the shoreline base.
        mRootNode->getOrCreateStateSet()->addUniform(new osg::Uniform("clipPlane", osg::Vec4f(0.f, 0.f, 0.f, 0.f)));
        // OT3-1269: 1 = cap the point lights by the sun's headroom (lib/light/clamp.glsl dayCapPoint).
        // configureFog sets it per cell: 0 in interiors, dayCapLevel outdoors.
        {
            osg::ref_ptr<osg::Uniform> dayCap = new osg::Uniform("webDayCap", 0.f);
            dayCap->setDataVariance(osg::Object::DYNAMIC);
            mRootNode->getOrCreateStateSet()->addUniform(dayCap);
        }
#endif
        // OT3-1186: the aerial haze (fog.glsl); off (sigma 0) until an exterior weather configures it.
        mAerialHazeUniform = new osg::Uniform("aerialHaze", osg::Vec4f(0.f, 0.f, 1800.f, 0.f));
        mRootNode->getOrCreateStateSet()->addUniform(mAerialHazeUniform);

        if (reverseZ)
        {
            osg::ref_ptr<osg::ClipControl> clipcontrol
                = new osg::ClipControl(osg::ClipControl::LOWER_LEFT, osg::ClipControl::ZERO_TO_ONE);
            mRootNode->getOrCreateStateSet()->setAttributeAndModes(new SceneUtil::AutoDepth, osg::StateAttribute::ON);
            mRootNode->getOrCreateStateSet()->setAttributeAndModes(clipcontrol, osg::StateAttribute::ON);
        }

        mRootNode->getOrCreateStateSet()->setMode(
            GL_LIGHTING, osg::StateAttribute::OFF | osg::StateAttribute::PROTECTED | osg::StateAttribute::OVERRIDE);

        SceneUtil::setCameraClearDepth(mViewer->getCamera());

        updateProjectionMatrix();

        mViewer->getCamera()->setClearMask(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT | GL_STENCIL_BUFFER_BIT);
#ifdef __EMSCRIPTEN__
        // OT3-1822: a graphics step down while the game runs, through the paths a settings change takes.
        WebRtCaps::sApply = [this] {
            mPostProcessor->resize();
            if (WebRtCaps::sNoScreenEffects)
                mPostProcessor->dropScreenEffects();
            mWater->processChangedSettings({ { "Water", "rtt size" } });
        };
        WebRtCaps::sApplyScale = [this] { mPostProcessor->resize(); }; // OT3-1127
#endif
    }

    RenderingManager::~RenderingManager()
    {
        WebRtCaps::sApply = nullptr;
        WebRtCaps::sApplyScale = nullptr;
        // let background loading thread finish before we delete anything else
        mWorkQueue = nullptr;
    }

    osgUtil::IncrementalCompileOperation* RenderingManager::getIncrementalCompileOperation()
    {
        return mViewer->getIncrementalCompileOperation();
    }

    MWRender::Objects& RenderingManager::getObjects()
    {
        return *mObjects.get();
    }

    Resource::ResourceSystem* RenderingManager::getResourceSystem()
    {
        return mResourceSystem;
    }

    SceneUtil::WorkQueue* RenderingManager::getWorkQueue()
    {
        return mWorkQueue.get();
    }

    Terrain::World* RenderingManager::getTerrain()
    {
        return mTerrain;
    }

    void RenderingManager::preloadCommonAssets()
    {
        osg::ref_ptr<PreloadCommonAssetsWorkItem> workItem(new PreloadCommonAssetsWorkItem(mResourceSystem));
        mSky->listAssetsToPreload(workItem->mModels, workItem->mTextures);
        mWater->listAssetsToPreload(workItem->mTextures);

        workItem->mModels.push_back(Settings::models().mXbaseanim);
        workItem->mModels.push_back(Settings::models().mXbaseanim1st);
        workItem->mModels.push_back(Settings::models().mXbaseanimfemale);
        workItem->mModels.push_back(Settings::models().mXargonianswimkna);

        workItem->mKeyframes.push_back(Settings::models().mXbaseanimkf);
        workItem->mKeyframes.push_back(Settings::models().mXbaseanim1stkf);
        workItem->mKeyframes.push_back(Settings::models().mXbaseanimfemalekf);
        workItem->mKeyframes.push_back(Settings::models().mXargonianswimknakf);

        workItem->mTextures.emplace_back("textures/_land_default.dds");

        mWorkQueue->addWorkItem(std::move(workItem));
    }

    double RenderingManager::getReferenceTime() const
    {
        return mViewer->getFrameStamp()->getReferenceTime();
    }

    SceneUtil::LightManager* RenderingManager::getLightRoot()
    {
        return mSceneRoot.get();
    }

    void RenderingManager::setNightEyeFactor(float factor)
    {
        if (factor != mNightEyeFactor)
        {
            mNightEyeFactor = factor;
            updateAmbient();
        }
    }

    void RenderingManager::setAmbientColour(const osg::Vec4f& colour)
    {
        mAmbientColor = colour;
        updateAmbient();
    }

    int RenderingManager::skyGetMasserPhase() const
    {
        return mSky->getMasserPhase();
    }

    int RenderingManager::skyGetSecundaPhase() const
    {
        return mSky->getSecundaPhase();
    }

    void RenderingManager::skySetMoonColour(bool red)
    {
        mSky->setMoonColour(red);
    }

    void RenderingManager::configureAmbient(const MWWorld::Cell& cell)
    {
        bool isInterior = !cell.isExterior() && !cell.isQuasiExterior();
        if (isInterior && mLampCell != cell.getId())
        {
            mLampCell = cell.getId();
            mLampAim.reset();
        }
        bool needsAdjusting = false;
        needsAdjusting = isInterior && (!Settings::shaders().mClassicFalloff || Settings::shaders().mClusteredLighting);

        osg::Vec4f ambient = SceneUtil::colourFromRGB(cell.getMood().mAmbiantColor);
        osg::Vec4f diffuse = SceneUtil::colourFromRGB(cell.getMood().mDirectionalColor);
        const osg::Vec4f specular = diffuse;
        float fogBoost = 1.f; // OT3-1194 F2
        mRoomFill = osg::Vec3f();

        if (needsAdjusting)
        {
            constexpr float pR = 0.2126f;
            constexpr float pG = 0.7152f;
            constexpr float pB = 0.0722f;

            // we already work in linear RGB so no conversions are needed for the luminosity function
            float relativeLuminance = pR * ambient.r() + pG * ambient.g() + pB * ambient.b();
            const float minimumAmbientLuminance = Settings::shaders().mMinimumInteriorBrightness;
            if (relativeLuminance < minimumAmbientLuminance)
            {
                // brighten ambient so it reaches the minimum threshold but no more, we want to mess with content data
                // as least we can
                const SceneUtil::WebClamps::AmbientLift lift = SceneUtil::WebClamps::ambientLift(
                    relativeLuminance, minimumAmbientLuminance, Settings::shaders().mWebRoomColour); // OT3-3771
                for (int i = 0; i < 3; ++i)
                    ambient[i] = ambient[i] * lift.mColour + lift.mGrey;
                fogBoost = SceneUtil::WebClamps::interiorFogBoost(relativeLuminance, minimumAmbientLuminance);

                // OT3-2791: the light with a direction takes its part of the lift, so a dark room keeps its shape.
                if (Settings::shaders().mWebRoomShape)
                {
                    const SceneUtil::WebClamps::RoomLight share = SceneUtil::WebClamps::roomShape(relativeLuminance,
                        pR * diffuse.r() + pG * diffuse.g() + pB * diffuse.b(),
                        std::max({ diffuse.r(), diffuse.g(), diffuse.b() }), minimumAmbientLuminance);
                    // What metal mirrors is the whole room: that light moved, it did not go.
                    mRoomFill = osg::Vec3f(ambient.r(), ambient.g(), ambient.b()) * (1.f - share.mAmbient);
                    for (int i = 0; i < 3; ++i)
                    {
                        ambient[i] *= share.mAmbient;
                        diffuse[i] *= share.mDirectional;
                    }
                }
            }
        }
        mFog->setInteriorFogBoost(fogBoost);

        setAmbientColour(ambient);

        setSunColour(diffuse, specular, 1.f);
        // OT3-1175: an interior's sun is its own light, never a weather's veiled one (the weather
        // update does not run indoors, so nothing else resets the uniform).
        mSharedUniformStateUpdater->setSunDirectness(1.f);
        mPostProcessor->getSunShadow()->setDirectness(1.f);
        // This is total nonsense but it's what Morrowind uses
        static const osg::Vec4f interiorSunPos
            = osg::Vec4f(-1.f, osg::DegreesToRadians(45.f), osg::DegreesToRadians(45.f), 0.f);
        mPostProcessor->getStateUpdater()->setSunPos(interiorSunPos, false);
        mPostProcessor->getStateUpdater()->setSunVec(-interiorSunPos);
        mSunLight->setPosition(interiorSunPos);
        mShadowManager->setBesideLight(osg::Vec3f(0.f, 1.f, 0.f));
    }

    void RenderingManager::updateLampShadows(float dt)
    {
        if (!Settings::shaders().mWebLampShadow || mPlayerAnimation == nullptr)
            return;
        if (mShadowManager->isOutdoors())
        {
            mLampCell = ESM::RefId(); // the next room is a new one, also the one just left
            return;
        }
        const osg::Vec3f at = mPlayerAnimation->getPtr().getRefData().getPosition().asVec3() + osg::Vec3f(0, 0, 64);
        // The sum is the last frame's. One taken from far away is from before a door or a teleport.
        const SceneUtil::LampAim::Vec& from = mSceneRoot->getLampSum().at();
        if ((osg::Vec3f(from.x, from.y, from.z) - at).length2() < 256.f * 256.f)
            mLampAim.update(mSceneRoot->getLampSum(), dt);
        else
            mLampAim.reset();
        mSceneRoot->setLampPoint(at);
        const SceneUtil::LampAim::Vec& light = mLampAim.now();
        mShadowManager->setIndoorLight(osg::Vec3f(light.x, light.y, light.z));
    }

    void RenderingManager::updateOwnShadow(float dt)
    {
        const bool firstPerson
            = mPlayerAnimation != nullptr && mPlayerAnimation->getViewMode() == NpcAnimation::VM_FirstPerson;
        if (!Settings::shadows().mWebOwnShadow || !Settings::shadows().mPlayerShadows || !firstPerson)
        {
            mOwnShadow = nullptr;
            return;
        }
        const bool casting = mShadowManager->isCasting();
        if (mOwnShadow == nullptr)
        {
            if (!casting)
                return;
            mOwnShadow = OwnShadow::make(*mPlayerAnimation, *mPlayerNode, mResourceSystem);
        }
        mOwnShadow->setCasting(casting);
        if (casting)
            mOwnShadow->follow(*mPlayerAnimation, dt);
    }

    void RenderingManager::setSunColour(const osg::Vec4f& diffuse, const osg::Vec4f& specular, float sunVis)
    {
        // need to wrap this in a StateUpdater?
        mSunLight->setDiffuse(diffuse);
        mSunLight->setSpecular(osg::Vec4f(specular.x(), specular.y(), specular.z(), specular.w() * sunVis));

        mPostProcessor->getStateUpdater()->setSunColor(diffuse);
        mPostProcessor->getStateUpdater()->setSunVis(sunVis);
        mSunVis = sunVis;
    }

    void RenderingManager::setSunDirectness(float directness)
    {
        mShadowManager->setSunDirectness(directness);
        // OT3-1175 (O1): the lighting shader's split of the sun into a shadowed beam and unshadowed sky light.
        // [Shaders] weather light = false (?wxlight=0) keeps the old look on both renderers: the WebGPU
        // modules are baked with the define on, so the off state is the uniform at 1.
        const float beam = Settings::shaders().mWeatherLight ? directness : 1.f;
        mSharedUniformStateUpdater->setSunDirectness(beam);
        mPostProcessor->getSunShadow()->setDirectness(beam);
        // OT3-2474: a highlight is a reflection of the beam. With the hidden sun's at full strength, wet rocks shone like
        // lamps in the rain. The alpha is the water's own (water.frag). setSunColour and setMoonLight come first, every frame.
        const osg::Vec4f specular = mSunLight->getSpecular();
        mSunLight->setSpecular(osg::Vec4f(specular.x() * beam, specular.y() * beam, specular.z() * beam, specular.w()));
        if (mSkyShare >= MWWorld::NightLight::sSkyShare)
            return;
        // OT3-3619: the sky's share alone sinks with the hour. The beam, its highlight and its shadow stay as strong as they were.
        const MWWorld::NightLight::Sunk sunk = MWWorld::NightLight::sinkSky(beam, mSkyShare);
        const osg::Vec4f diffuse = mSunLight->getDiffuse();
        const osg::Vec4f dimmed(diffuse.x() * sunk.mLight, diffuse.y() * sunk.mLight, diffuse.z() * sunk.mLight, diffuse.w());
        mSunLight->setDiffuse(dimmed);
        mPostProcessor->getStateUpdater()->setSunColor(dimmed);
        mSharedUniformStateUpdater->setSunDirectness(sunk.mDirectness);
        mPostProcessor->getSunShadow()->setDirectness(sunk.mDirectness);
    }

    void RenderingManager::setSkyCurve(const osg::Vec4f& sky, float glareView, float daylight)
    {
        mSkyCurve = 0.f;
        if (!Settings::shaders().mWebSkyCurve)
            return;
        mSkyCurve = SceneUtil::SkyCurve::number(sky.x(), sky.y(), sky.z());
        // The fourth number of the sun's colour is 1 everywhere else and read by horizon.glsl alone.
        const osg::Vec4f diffuse = mSunLight->getDiffuse();
        mSunLight->setDiffuse(
            osg::Vec4f(diffuse.x(), diffuse.y(), diffuse.z(), 1.f - SceneUtil::SkyCurve::glow(glareView, daylight)));
    }

    void RenderingManager::setMoonLight(
        const osg::Vec3f& toMoon, const osg::Vec3f& besidePath, float directness, float shine, float glare)
    {
        mShadowManager->setBesideLight(besidePath);
        // setSunDirection put the unseen sun here this frame.
        const osg::Vec4f unseen = mSunLight->getPosition();
        const float unseenUp = unseen.z() / osg::Vec3f(unseen.x(), unseen.y(), unseen.z()).length();
        const float lift = MWWorld::NightLight::keepGround(unseenUp, glare, toMoon.z(), directness, mSkyShare);
        const osg::Vec4f diffuse = mSunLight->getDiffuse();
        const osg::Vec4f lifted(diffuse.x() * lift, diffuse.y() * lift, diffuse.z() * lift, diffuse.w());
        mSunLight->setDiffuse(lifted);
        mPostProcessor->getStateUpdater()->setSunColor(lifted);
        mSunLight->setPosition(osg::Vec4f(toMoon, 0.f));
        mPostProcessor->getStateUpdater()->setSunVec(osg::Vec4f(-toMoon, 0.f));
        // A highlight is the moon's own: setSunDirectness fades it out with Masser, before the light changes place. water.frag
        // alone reads the alpha, at full strength from SUN_SPEC_FADING_THRESHOLD (0.15) on; by night it was 0
        // (WeatherManager's glareFade), so the sea had no glint at all.
        osg::Vec4f specular = mSunLight->getSpecular();
        specular.w() = 0.15f * shine;
        // setSunDirectness is about to take the colour times the beam: given back what that is less than the shine.
        if (directness > 0.f && shine != directness)
            for (int i = 0; i < 3; ++i)
                specular[i] *= shine / directness;
        mSunLight->setSpecular(specular);
    }

    void RenderingManager::setSunDirection(const osg::Vec3f& direction, float lowNight)
    {
        osg::Vec3f position = -direction;

        // This is based on the exterior sun orbit and won't make sense for interiors, see WeatherManager::update
        position.z() = 400.f - std::abs(position.x());

        // The sun is not always synchronized with the sunlight because reasons
        osg::Vec3f sunlightPos = Settings::shaders().mMatchSunlightToSun ? position : -direction;
        if (lowNight > 0.f)
            sunlightPos.z() = MWWorld::NightLight::unseenHeight(sunlightPos.z(), -direction.z(), lowNight);
        // need to wrap this in a StateUpdater?
        mSunLight->setPosition(osg::Vec4f(sunlightPos, 0.f));
        mShadowManager->setBesideLight(osg::Vec3f(0.f, 1.f, 0.f)); // the sun goes from east to west; setMoonLight comes after

        mSky->setSunDirection(position);

        mPostProcessor->getStateUpdater()->setSunPos(osg::Vec4f(position, 0.f), mNight);
        mPostProcessor->getStateUpdater()->setSunVec(osg::Vec4f(-sunlightPos, 0.f));
    }

    void RenderingManager::setNight(bool isNight)
    {
        mNight = isNight;
#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)
        SceneUtil::setWebShadowNight(isNight); // OT3-1105: window.__omwShadowStats.night
#endif
    }

    void RenderingManager::addCell(const MWWorld::CellStore* store)
    {
        mPathgrid->addCell(store);

        mWater->changeCell(store);

        if (store->getCell()->isExterior())
        {
            enableTerrain(true, store->getCell()->getWorldSpace());
            mTerrain->loadCell(store->getCell()->getGridX(), store->getCell()->getGridY());
        }
    }
    void RenderingManager::removeCell(const MWWorld::CellStore* store)
    {
        mPathgrid->removeCell(store);
        mActorsPaths->removeCell(store);
        mObjects->removeCell(store);

        if (store->getCell()->isExterior())
        {
            getWorldspaceChunkMgr(store->getCell()->getWorldSpace())
                .mTerrain->unloadCell(store->getCell()->getGridX(), store->getCell()->getGridY());
        }

        mWater->removeCell(store);
    }

    void RenderingManager::enableTerrain(bool enable, ESM::RefId worldspace)
    {
        if (!enable)
            mWater->setCullCallback(nullptr);
        else
        {
            WorldspaceChunkMgr& newChunks = getWorldspaceChunkMgr(worldspace);
            if (newChunks.mTerrain.get() != mTerrain)
            {
                mTerrain->enable(false);
                mTerrain = newChunks.mTerrain.get();
                mGroundcover = newChunks.mGroundcover.get();
                mObjectPaging = newChunks.mObjectPaging.get();
            }
        }
        mTerrain->enable(enable);
        // OT3-811: WHETHER THE LAND IS ON, each time it changes. A terrain world left off in an
        // exterior hides the land and every paged object at once (only the active grid's objects
        // draw), which is what a live report of "no land, objects floating over a white void" looks
        // like. One line per change (a door, a cell grid move); "[terrain]" ships to /clientlog.
        static int sLastEnabled = -1;
        static ESM::RefId sLastWorldspace;
        if (sLastEnabled != static_cast<int>(enable) || (enable && sLastWorldspace != worldspace))
        {
            sLastEnabled = static_cast<int>(enable);
            if (enable)
                sLastWorldspace = worldspace;
            Log(Debug::Info) << "[terrain] " << (enable ? "on" : "off") << " worldspace "
                             << worldspace.toDebugString()
                             << (dynamic_cast<Terrain::QuadTreeWorld*>(mTerrain) ? " (quadtree)" : " (grid)");
        }
    }

    void RenderingManager::setSkyEnabled(bool enabled)
    {
        mSky->setEnabled(enabled);
        if (enabled)
            mShadowManager->enableOutdoorMode();
        else
            mShadowManager->enableIndoorMode(Settings::shadows());
        mPostProcessor->getStateUpdater()->setIsInterior(!enabled);
    }

    bool RenderingManager::toggleBorders()
    {
        bool borders = !mTerrain->getBordersVisible();
        mTerrain->setBordersVisible(borders);
        return borders;
    }

    bool RenderingManager::toggleRenderMode(RenderMode mode)
    {
        if (mode == Render_CollisionDebug || mode == Render_Pathgrid)
            return mPathgrid->toggleRenderMode(mode);
        else if (mode == Render_Wireframe)
        {
            bool wireframe = !mStateUpdater->getWireframe();
            mStateUpdater->setWireframe(wireframe);
            return wireframe;
        }
        else if (mode == Render_Water)
        {
            return mWater->toggle();
        }
        else if (mode == Render_Scene)
        {
            const auto wm = MWBase::Environment::get().getWindowManager();
            unsigned int mask = wm->getCullMask();
            bool enabled = !(mask & sToggleWorldMask);
            if (enabled)
                mask |= sToggleWorldMask;
            else
                mask &= ~sToggleWorldMask;
            mWater->showWorld(enabled);
            wm->setCullMask(mask);
            return enabled;
        }
        else if (mode == Render_NavMesh)
        {
            return mNavMesh->toggle();
        }
        else if (mode == Render_ActorsPaths)
        {
            return mActorsPaths->toggle();
        }
        else if (mode == Render_RecastMesh)
        {
            return mRecastMesh->toggle();
        }
        return false;
    }

    void RenderingManager::configureFog(const MWWorld::Cell& cell)
    {
        mFog->configure(mFogViewDistance.mInit ? mFogViewDistance.mCur : mViewDistance, cell);
#ifdef __EMSCRIPTEN__
        setWebDayCap(0.f);
        setShadeShape(0.f);
        mSkyCurve = 0.f;
#endif
    }

    void RenderingManager::setOriginalFog(float weatherShare, float depth)
    {
        float share = Settings::fog().mWebOriginalStorm ? weatherShare : 0.f;
        // OT3-3706: a room with a sky of its own is Mournhold's five squares: walls all round, 46 to 213 m wide. Every weather there.
        if (Settings::fog().mWebOriginalCityFog && !MWBase::Environment::get().getWorld()->isCellExterior())
            share = 1.f;
        mFog->setOriginalFog(share, depth);
    }

    void RenderingManager::configureFog(
        float fogDepth, float underwaterFog, float dlFactor, float dlOffset, const osg::Vec4f& color, float hazeHeight)
    {
        mFog->configure(mFogViewDistance.mInit ? mFogViewDistance.mCur : mViewDistance, fogDepth, underwaterFog, dlFactor, dlOffset, color, hazeHeight);
#ifdef __EMSCRIPTEN__
        // The weather's fog: exteriors and quasi-exteriors, where the sun is real.
        const osg::Vec3d eye = mCamera->getPosition();
        setWebDayCap(SceneUtil::WebClamps::snowCapLevel(
            SceneUtil::WebClamps::dayCapLevel(
                Settings::shaders().mWebLightDayCap, Settings::shaders().mWebSunCap, WebScene::floatSceneActive()),
            Settings::shaders().mWebSnowSoft, WebScene::floatSceneActive(), eye.x(), eye.y()));
        setShadeShape(Settings::shaders().mWebShadeShape);
#endif
    }

#ifdef __EMSCRIPTEN__
    void RenderingManager::setShadeShape(float strength)
    {
        if (strength == mShadeShape)
            return;
        mShadeShape = strength;
        updateAmbient();
    }

    void RenderingManager::setWebDayCap(float level)
    {
        if (osg::Uniform* u = mRootNode->getOrCreateStateSet()->getUniform("webDayCap"))
            u->set(level);
        SceneUtil::setActorLightCap(level); // OT3-2871
    }
#endif

    void RenderingManager::configureAerialHaze(float fogDepthRatio, float height)
    {
        // Quasi-exteriors (Mournhold) run the weather over an interior's flat floor: no haze there
        // until a flat-haze branch exists (the E1 note's Q1).
        const MWBase::World* world = MWBase::Environment::get().getWorld();
        if (!world->isCellExterior())
            height = 0.f;
        mFog->configureAerialHaze(fogDepthRatio, height);
    }

    SkyManager* RenderingManager::getSkyManager()
    {
        return mSky.get();
    }

    void RenderingManager::update(float dt, bool paused)
    {
        reportStats();
        if (mPlayerAnimation)
            mPlayerAnimation->showKitWhenHere();
        updateOwnShadow(paused ? 0.f : dt);
#ifdef __EMSCRIPTEN__
        publishWebActorDraws(mViewer->getFrameStamp()->getFrameNumber()); // OT3-1108: window.__omwActorDraws
#endif

        mResourceSystem->getSceneManager()->getShaderManager().update(*mViewer);
        mResourceSystem->getImageManager()->refillCutOff();

        // OT3-1157, OT3-2513: takes in the maps the thread has made and hands it the next diffuse, one a frame at most.
        if (mGeneratedMaps != nullptr)
        {
            mGeneratedMaps->update(dt * 1000.0);
#ifdef __EMSCRIPTEN__
            if (mViewer->getFrameStamp()->getFrameNumber() % 120 == 0)
                MAIN_THREAD_ASYNC_EM_ASM(
                    { globalThis.__omwGenMaps = ({ level : $0, maps : $1, bytes : $2, queued : $3 }); }, // () keeps the commas out of the macro
                    mGeneratedMaps->level(), static_cast<int>(mGeneratedMaps->mapsHeld()),
                    static_cast<double>(mGeneratedMaps->bytesHeld()), static_cast<int>(mGeneratedMaps->queued()));
#endif
        }

        updateLampShadows(paused ? 0.f : dt);

        mWater->setRainIntensity(mSky->getRainRipplesEnabled() ? mSky->getPrecipitationAlpha() : 0.f);

        mWater->update(dt, paused);
        if (!paused)
        {
            mEffectManager->update(dt);
            mSky->update(dt);

            const MWWorld::Ptr& player = mPlayerAnimation->getPtr();
            osg::Vec3f playerPos(player.getRefData().getPosition().asVec3());

            float windSpeed = mSky->isEnabled() ? mSky->getBaseWindSpeed() : 0.f; // no wind indoors (OT3-1253)
            mSharedUniformStateUpdater->setWindSpeed(windSpeed);
            mSharedUniformStateUpdater->setPlayerPos(playerPos);

            if (mSky->isEnabled()) // OT3-1337: the smoke of chimneys and fumaroles
                NifOsg::setPlumeWind(mSky->getLowWind(), mViewer->getFrameStamp()->getSimulationTime(), dt);
        }

        updateNavMesh();
        updateRecastMesh();

        // OT3-1047: the land fog's clip distance glides toward the (stepped) view distance
        if (mFogViewDistance.mInit)
            mFogViewDistance.step(dt);

        if (mUpdateProjectionMatrix)
        {
            mUpdateProjectionMatrix = false;
            updateProjectionMatrix();
        }
        mCamera->update(dt, paused);

        bool isUnderwater = mWater->isUnderwater(mCamera->getPosition());

        updateWaterLook(paused ? 0.f : dt, mCamera->getPosition());

        // OT3-2729: the nearer of the two: a step down moves the far plane at once and the fog over 1.5 s.
        mFog->setRoomReach(mFogViewDistance.mInit ? std::min(mFogViewDistance.mCur, mViewDistance) : mViewDistance,
            mSkyBlending ? Settings::fog().mSkyBlendingStart.get() : 1.f);
        float fogStart = mFog->getFogStart(isUnderwater);
        float fogEnd = mFog->getFogEnd(isUnderwater);

        // OT3-1340 (U6): cut the far plane to the underwater fog end (read from the fog manager every
        // frame, never a number here) while the camera is under water; restore it on the way up.
        {
            // OT3-3384: and outdoors to the end of a storm's fog, where the last tenth melts into the sky.
            const float cap = isUnderwater ? underwaterFarCap(isUnderwater, fogEnd, mViewDistance)
                : mSkyBlending && Settings::fog().mWebStormFar && mFog->isExterior()
                ? stormFarCap(fogEnd, Settings::fog().mSkyBlendingStart, mViewDistance, mFog->getOriginalFog())
                : 0.f;
            if (std::abs(cap - mUnderwaterFarCap) > 0.5f)
            {
                mUnderwaterFarCap = cap;
                updateProjectionMatrix();
            }
            ++mUwFrames;
            if (isUnderwater)
                ++mUwFramesUnder;
#ifdef __EMSCRIPTEN__
            if (mViewer->getFrameStamp()->getFrameNumber() % 4 == 0)
                EM_ASM({ globalThis.__omwUw = ({ frame : $0, uw : $1, far : $2 }); }, static_cast<double>(mUwFrames),
                    static_cast<double>(mUwFramesUnder), static_cast<double>(effectiveFar(mViewDistance, mUnderwaterFarCap, mNearClip)));
#endif
        }
        osg::Vec4f fogColor = mFog->getFogColor(isUnderwater);

        mStateUpdater->setFogStart(fogStart);
        mStateUpdater->setFogEnd(fogEnd);
        setFogColor(fogColor);
        mWater->setSceneFog(fogStart, fogEnd, fogColor);
        mStateUpdater->setSkyCurve(isUnderwater ? 0.f : mSkyCurve);
        mWater->setSkyCurve(isUnderwater ? 0.f : mSkyCurve);
        {
            // OT3-1186: set only on a change, so the uniform's modified count (and WebGPU's material
            // block) stays put between weather updates.
            const osg::Vec4f haze = mFog->getAerialHaze(isUnderwater);
            osg::Vec4f cur;
            if (!mAerialHazeUniform->get(cur) || cur != haze)
                mAerialHazeUniform->set(haze);
        }

        auto world = MWBase::Environment::get().getWorld();
        const auto& stateUpdater = mPostProcessor->getStateUpdater();

        stateUpdater->setFogRange(fogStart, fogEnd);
        stateUpdater->setNearFar(mNearClip, effectiveFar(mViewDistance, mUnderwaterFarCap, mNearClip));
        stateUpdater->setIsUnderwater(isUnderwater);
        stateUpdater->setFogColor(fogColor);
        stateUpdater->setGameHour(world->getTimeManager()->getSkyTimeStamp().getHour()); // OT3-1096: the sky's hour
        if (WindowLights* lights = WindowLights::get())
            lights->update(world->getTimeManager()->getSkyTimeStamp().getHour()); // OT3-1245
        stateUpdater->setWeatherId(world->getCurrentWeatherScriptId());
        stateUpdater->setNextWeatherId(world->getNextWeatherScriptId());
        stateUpdater->setWeatherTransition(world->getWeatherTransition());
        stateUpdater->setWindSpeed(world->getWindSpeed());
        if (SceneUtil::PostCloudShade* const shade = mPostProcessor->getCloudShade())
        {
            const SkyManager::CloudLayers clouds = mSky->getCloudLayers();
            using Shade = SceneUtil::PostCloudShade;
            shade->set(clouds.mNow, Shade::share(world->getCurrentWeatherScriptId(), 1.f - clouds.mBlend, mSunVis > 0.f), clouds.mNext,
                Shade::share(world->getNextWeatherScriptId(), clouds.mBlend, mSunVis > 0.f), clouds.mDrift);
            shade->setHaze(mFog->getAerialHaze(isUnderwater));
        }
        stateUpdater->setSkyColor(mSky->getSkyColor());
        mPostProcessor->setUnderwaterFlag(isUnderwater);

        updatePbrLite(paused ? 0.f : dt, fogColor, isUnderwater);
    }

    void RenderingManager::updatePbrLite(float dt, const osg::Vec4f& fogColor, bool underwater)
    {
        if (!Settings::shaders().mPbrLite)
            return;
        // OT3-1216: the world's wetness follows the weather's rain (its transition factor included),
        // soaking over 30 s and drying over 3 minutes (pbrmath.hpp). Indoors the sky is off: what the
        // shader gets is 0 (covered interiors stay dry) and the ramp dries on. OT3-2850: who comes out into the
        // rain, arrives or logs in there finds the ground wet, not dry and darkening for half a minute.
        const bool exposed = mSky->isEnabled();
        const float rain = exposed && mSky->hasRain() ? mSky->getPrecipitationAlpha() : 0.f;
        const bool cameOut = exposed && !mPbrWasExposed;
        mPbrWetness = SceneUtil::Pbr::wetnessAt(mPbrWetness, mPbrLastRain, rain, mPbrWasExposed, exposed, dt);
        mPbrLastRain = rain;
        mPbrWasExposed = exposed;
        // OT3-2556: no rain falls on the bed of the sea: with the eye under water nothing is wet (nor is the land above).
        const float wet = Settings::shaders().mPbrWetness && exposed && !underwater ? mPbrWetness : 0.f;
        // OT3-1238: rain wets nothing under a roof. The map of the roofs is kept only while something is wet.
        const bool dryRoofs = mRainCover != nullptr;
        if (dryRoofs && wet > 0.f)
        {
            const osg::Vec3f eye = mCamera->getPosition();
            const bool arrived = cameOut || (eye - mRainCoverPlace).length2() > 2048.f * 2048.f;
            mRainCover->update(eye, dt, arrived);
            mRainCoverPlace = eye;
        }

        // OT3-1208: the hemisphere the ambient specular reflects. Outdoors: the weather's sky colour,
        // the fog colour at the horizon, the ambient at half below; indoors all three from the ambient.
        // Under water the fog there is all there is to mirror, above too (OT3-2556).
        const osg::Vec3f ambient(mAmbientColor.r(), mAmbientColor.g(), mAmbientColor.b());
        const osg::Vec3f room = ambient + mRoomFill; // OT3-2791: read indoors only, where configureAmbient has set it
        const osg::Vec3f horizon = exposed ? osg::Vec3f(fogColor.r(), fogColor.g(), fogColor.b()) : room;
        const osg::Vec3f sky = !exposed
            ? room
            : underwater ? horizon
                         : osg::Vec3f(mSky->getSkyColor().r(), mSky->getSkyColor().g(), mSky->getSkyColor().b());
        const bool treeShade = Settings::shaders().mWebWetTreeShade; // OT3-1278 (pbrlite.glsl pbrOpenSky): -1 or 2
        const osg::Vec4f state(SceneUtil::pbrHighlightState(), wet, Settings::shaders().mPbrGlass ? 1.f : 0.f,
            dryRoofs ? (treeShade ? 2.f : 1.f) : (treeShade ? -1.f : 0.f));
        mSharedUniformStateUpdater->setPbr(state, sky, horizon, (exposed ? ambient : room) * 0.5f);
    }

    // OT3-1306 / OT3-1335 / OT3-1315 / OT3-1147 / OT3-1356: the water at the camera (its class from the
    // cell's region, the swamp's share from the land around, both eased over ~3 s so a border never
    // recolours the screen at once), the underwater fog colour by the sun and the place, and the water
    // shader's uniforms. Settings are read each frame: a page switch or the options menu takes effect live.
    void RenderingManager::updateWaterLook(float dt, const osg::Vec3f& cameraPos)
    {
        const int colour = Settings::water().mWebWaterColour;
        const bool caustics = Settings::water().mWebCaustics;
        const bool foam = Settings::water().mWebShoreFoam;

        int classId = WaterLook::Clear;
        float swampiness = 0.f;
        bool interior = false;
        const MWWorld::Ptr& player = mPlayerAnimation ? mPlayerAnimation->getPtr() : MWWorld::Ptr();
        const MWWorld::Cell* cell = (!player.isEmpty() && player.getCell()) ? player.getCell()->getCell() : nullptr;
        if (cell)
        {
            interior = !cell->isExterior() && !cell->isQuasiExterior();
            if (interior)
                classId = WaterLook::Interior;
            else
            {
                const std::string region = cell->getRegion().toString();
                classId = WaterLook::classForRegion(region);
                swampiness = WaterLook::swampiness(region);
            }
        }

        // The land within 1.5 cells: the swamp's share where the region can be swamp, and how open the water is to the sea,
        // for the surf (OT3-2528). 24 height reads once a second.
        mWaterEnclosureTimer -= dt;
        if (!cell || !cell->isExterior())
        {
            mWaterSwampTarget = 0.f;
            mWaterOpen = 0;
        }
        else if (mWaterEnclosureTimer <= 0.f || !mWaterLookInit)
        {
            mWaterEnclosureTimer = 1.f;
            const float level = static_cast<float>(mWater->getPosition().z());
            bool land[WaterLook::kEnclosureRings * WaterLook::kEnclosureDirs];
            int n = 0;
            for (float radius : WaterLook::kEnclosureRadius)
                for (int d = 0; d < WaterLook::kEnclosureDirs; ++d)
                {
                    const float a = float(d) * (2.f * osg::PIf / WaterLook::kEnclosureDirs);
                    const osg::Vec3f at(cameraPos.x() + radius * std::cos(a), cameraPos.y() + radius * std::sin(a), 0.f);
                    land[n++] = getTerrainHeightAt(at, cell->getWorldSpace()) > level;
                }
            mWaterSwampTarget = WaterLook::swampAt(swampiness, land, WaterLook::kEnclosureRings, WaterLook::kEnclosureDirs);
            mWaterOpen = WaterLook::openDirections(land, WaterLook::kEnclosureRings, WaterLook::kEnclosureDirs);
        }

        const WaterLook::Mixed target = WaterLook::waterAt(classId, mWaterSwampTarget);
        const float t = mWaterLookInit ? dt : 1e6f; // the first frame (and a load) takes the target at once
        // OT3-2066: the sea's state from the weather's wind (the sky's, eased over a weather change).
        const int seaLevel = Settings::water().mWebSeaState;
        mWaterSea.step(seaLevel > 0 ? WaterLook::seaStateFor(mSky->getBaseWindSpeed(), mWaterSwampTarget, interior) : 0.f,
            dt, !mWaterLookInit);
        for (int i = 0; i < 3; ++i)
        {
            mWaterK[i] = WaterLook::approach(mWaterK[i], target.k[i], t);
            mWaterDeep[i] = WaterLook::approach(mWaterDeep[i], target.deep[i], t);
        }
        mWaterCaustics = WaterLook::approach(mWaterCaustics, target.caustics, t);
        mWaterSurf = WaterLook::approach(mWaterSurf, WaterLook::surfFor(mSky->getBaseWindSpeed(), mWaterOpen, interior), t, 4.f);
        mWaterLookInit = true;

        // U2: the underwater fog colour (level 1 and up; CPU only).
        WaterLook::Mixed now{};
        for (int i = 0; i < 3; ++i)
        {
            now.k[i] = mWaterK[i];
            now.deep[i] = mWaterDeep[i];
        }
        const osg::Vec4f sunPos = mSunLight->getPosition();
        const osg::Vec3f sunDir = osg::Vec3f(sunPos.x(), sunPos.y(), sunPos.z());
        const float sunHeight = sunDir.length() > 0.f ? sunDir.z() / sunDir.length() : 1.f;
        if (colour >= 1)
            mFog->setUnderwaterLook(WaterLook::underwaterLightScale(mWaterDaylight, sunHeight, interior),
                osg::Vec3f(WaterLook::regionTint(now, 0), WaterLook::regionTint(now, 1), WaterLook::regionTint(now, 2)));
        else
            mFog->setUnderwaterLook(1.f, osg::Vec3f(1.f, 1.f, 1.f));

        // OT3-3643: seen from above, in the light of this moment. The fog under water keeps the place's own colour.
        if (Settings::water().mWebWaterHue && !interior)
        {
            const osg::Vec4f light = mSunLight->getDiffuse() + mSunLight->getAmbient();
            WaterLook::inRedLight(now, WaterLook::redLight(light.x(), light.y(), light.z()));
        }

        Water::Look look;
        look.mLook = osg::Vec4f(caustics ? mWaterCaustics : 0.f, colour >= 2 ? 1.f : 0.f, foam ? mWaterSurf : 0.f,
            Settings::water().mWebShoreTint && !interior ? 1.f : 0.f);
        look.mAbsorb = osg::Vec3f(now.k[0], now.k[1], now.k[2]) / WaterLook::sUnitsPerMetre;
        look.mDeep = osg::Vec3f(now.deep[0], now.deep[1], now.deep[2]);
        const osg::Vec4f uw = mFog->getFogColor(true);
        look.mUnderwaterColour = osg::Vec3f(uw.x(), uw.y(), uw.z());
        look.mSea = osg::Vec4f(mWaterSea.mState, static_cast<float>(mWaterSea.mExtra), seaLevel >= 2 && !interior ? 1.f : 0.f, 0.f);
        mWater->setLook(look);
    }

    void RenderingManager::updatePlayerPtr(const MWWorld::Ptr& ptr)
    {
        if (mPlayerAnimation.get())
        {
            setupPlayer(ptr);
            mPlayerAnimation->updatePtr(ptr);
            if (mOwnShadow)
                mOwnShadow->updatePtr(ptr);
        }
        mCamera->attachTo(ptr);
    }

    void RenderingManager::removePlayer(const MWWorld::Ptr& player)
    {
        mWater->removeEmitter(player);
    }

    void RenderingManager::rotateObject(const MWWorld::Ptr& ptr, const osg::Quat& rot)
    {
        if (ptr == mCamera->getTrackingPtr() && !mCamera->isVanityOrPreviewModeEnabled())
        {
            mCamera->rotateCameraToTrackingPtr();
        }

        ptr.getRefData().getBaseNode()->setAttitude(rot);
        if (auto* wgen = SceneUtil::WGen::hooks())
            wgen->move(*ptr.getRefData().getBaseNode());
    }

    void RenderingManager::moveObject(const MWWorld::Ptr& ptr, const osg::Vec3f& pos)
    {
        ptr.getRefData().getBaseNode()->setPosition(pos);
        if (auto* wgen = SceneUtil::WGen::hooks())
            wgen->move(*ptr.getRefData().getBaseNode());
    }

    void RenderingManager::scaleObject(const MWWorld::Ptr& ptr, const osg::Vec3f& scale)
    {
        ptr.getRefData().getBaseNode()->setScale(scale);
        if (auto* wgen = SceneUtil::WGen::hooks())
            wgen->move(*ptr.getRefData().getBaseNode());

        if (ptr == mCamera->getTrackingPtr()) // update height of camera
            mCamera->processViewChange();
    }

    void RenderingManager::removeObject(const MWWorld::Ptr& ptr)
    {
        mActorsPaths->remove(ptr);
        mObjects->removeObject(ptr);
        mWater->removeEmitter(ptr);
        mWater->removeWaterfall(ptr);
    }

    void RenderingManager::setWaterEnabled(bool enabled)
    {
        mWater->setEnabled(enabled);
        mSky->setWaterEnabled(enabled);

        mPostProcessor->getStateUpdater()->setIsWaterEnabled(enabled);
    }

    void RenderingManager::setWaterHeight(float height)
    {
        mWater->setCullCallback(mTerrain->getHeightCullCallback(height, Mask_Water));
        mWater->setHeight(height);
        mSky->setWaterHeight(height);

        mPostProcessor->getStateUpdater()->setWaterHeight(height);
    }

    void RenderingManager::screenshot(osg::Image* image, int w, int h)
    {
        mScreenshotManager->screenshot(image, w, h);
    }

    osg::Vec2f RenderingManager::getScreenCoords(const osg::BoundingBox& bb)
    {
        if (bb.valid())
        {
            const osg::Matrix viewProj
                = mViewer->getCamera()->getViewMatrix() * mViewer->getCamera()->getProjectionMatrix();
            const osg::Vec3f worldPoint((bb.xMin() + bb.xMax()) * 0.5f, (bb.yMin() + bb.yMax()) * 0.5f, bb.zMax());
            const osg::Vec4f clipPoint = osg::Vec4f(worldPoint, 1.0f) * viewProj;
            if (clipPoint.w() > 0.f)
            {
                const float screenPointX = (clipPoint.x() / clipPoint.w() + 1.f) * 0.5f;
                const float screenPointY = (clipPoint.y() / clipPoint.w() - 1.f) * (-0.5f);
                if (screenPointX >= 0.f && screenPointX <= 1.f && screenPointY >= 0.f && screenPointY <= 1.f)
                    return osg::Vec2f(screenPointX, screenPointY);
            }
        }

        return osg::Vec2f(0.5f, 0.f);
    }

    RenderingManager::RayResult getIntersectionResult(osgUtil::LineSegmentIntersector* intersector,
        const osg::ref_ptr<osgUtil::IntersectionVisitor>& visitor, std::span<const MWWorld::Ptr> ignoreList = {})
    {
        constexpr auto nonObjectWorldMask = Mask_Terrain | Mask_Water;
        RenderingManager::RayResult result;
        result.mHit = false;
        result.mRatio = 0;

        if (!intersector->containsIntersections())
            return result;

        auto test = [&](const osgUtil::LineSegmentIntersector::Intersection& intersection) {
            PtrHolder* ptrHolder = nullptr;
            std::vector<RefnumMarker*> refnumMarkers;
            bool hitNonObjectWorld = false;
            for (osg::Node* node : intersection.nodePath)
            {
                const auto& nodeMask = node->getNodeMask();
                if (!hitNonObjectWorld)
                    hitNonObjectWorld = nodeMask & nonObjectWorldMask;

                osg::UserDataContainer* userDataContainer = node->getUserDataContainer();
                if (!userDataContainer)
                    continue;
                for (unsigned int i = 0; i < userDataContainer->getNumUserObjects(); ++i)
                {
                    if (PtrHolder* p = dynamic_cast<PtrHolder*>(userDataContainer->getUserObject(i)))
                    {
                        if (std::find(ignoreList.begin(), ignoreList.end(), p->mPtr) == ignoreList.end())
                        {
                            ptrHolder = p;
                        }
                    }
                    if (RefnumMarker* r = dynamic_cast<RefnumMarker*>(userDataContainer->getUserObject(i)))
                    {
                        refnumMarkers.push_back(r);
                    }
                }
            }

            if (ptrHolder)
                result.mHitObject = ptrHolder->mPtr;

            unsigned int vertexCounter = 0;
            for (unsigned int i = 0; i < refnumMarkers.size(); ++i)
            {
                unsigned int intersectionIndex = intersection.indexList.empty() ? 0 : intersection.indexList[0];
                if (!refnumMarkers[i]->mNumVertices
                    || (intersectionIndex >= vertexCounter
                        && intersectionIndex < vertexCounter + refnumMarkers[i]->mNumVertices))
                {
                    auto it = std::find_if(
                        ignoreList.begin(), ignoreList.end(), [target = refnumMarkers[i]->mRefnum](const auto& ptr) {
                            return target == ptr.getCellRef().getRefNum();
                        });

                    if (it == ignoreList.end())
                    {
                        result.mHitRefnum = refnumMarkers[i]->mRefnum;
                    }

                    break;
                }
                vertexCounter += refnumMarkers[i]->mNumVertices;
            }

            if (!result.mHitObject.isEmpty() || result.mHitRefnum.isSet() || hitNonObjectWorld)
            {
                result.mHit = true;
                result.mHitPointWorld = intersection.getWorldIntersectPoint();
                result.mHitNormalWorld = intersection.getWorldIntersectNormal();
                result.mRatio = static_cast<float>(intersection.ratio);
            }
        };

        if (ignoreList.empty() || intersector->getIntersectionLimit() != osgUtil::LineSegmentIntersector::NO_LIMIT)
        {
            test(intersector->getFirstIntersection());
        }
        else
        {
            for (const auto& intersection : intersector->getIntersections())
            {
                test(intersection);

                if (result.mHit)
                {
                    break;
                }
            }
        }

        return result;
    }

    class IntersectionVisitorWithIgnoreList : public osgUtil::IntersectionVisitor
    {
    public:
        bool skipTransform(osg::Transform& transform)
        {
            if (mContainsPagedRefs)
                return false;

            osg::UserDataContainer* userDataContainer = transform.getUserDataContainer();
            if (!userDataContainer)
                return false;

            for (unsigned int i = 0; i < userDataContainer->getNumUserObjects(); ++i)
            {
                if (PtrHolder* p = dynamic_cast<PtrHolder*>(userDataContainer->getUserObject(i)))
                {
                    if (std::find(mIgnoreList.begin(), mIgnoreList.end(), p->mPtr) != mIgnoreList.end())
                    {
                        return true;
                    }
                }
            }

            return false;
        }

        void apply(osg::Transform& transform) override
        {
            if (skipTransform(transform))
            {
                return;
            }
            osgUtil::IntersectionVisitor::apply(transform);
        }

        void setIgnoreList(std::span<const MWWorld::Ptr> ignoreList) { mIgnoreList = ignoreList; }
        void setContainsPagedRefs(bool contains) { mContainsPagedRefs = contains; }

    private:
        std::span<const MWWorld::Ptr> mIgnoreList;
        bool mContainsPagedRefs = false;
    };

    osg::ref_ptr<osgUtil::IntersectionVisitor> RenderingManager::getIntersectionVisitor(
        osgUtil::Intersector* intersector, bool ignorePlayer, bool ignoreActors, bool ignoreTerrain,
        std::span<const MWWorld::Ptr> ignoreList)
    {
        if (!mIntersectionVisitor)
            mIntersectionVisitor = new IntersectionVisitorWithIgnoreList;

        mIntersectionVisitor->setIgnoreList(ignoreList);
        mIntersectionVisitor->setContainsPagedRefs(false);

        MWWorld::Scene* worldScene = MWBase::Environment::get().getWorldScene();
        for (const auto& ptr : ignoreList)
        {
            if (worldScene->isPagedRef(ptr))
            {
                mIntersectionVisitor->setContainsPagedRefs(true);
                intersector->setIntersectionLimit(osgUtil::LineSegmentIntersector::NO_LIMIT);
                break;
            }
        }

        mIntersectionVisitor->setTraversalNumber(mViewer->getFrameStamp()->getFrameNumber());
        mIntersectionVisitor->setFrameStamp(mViewer->getFrameStamp());
        mIntersectionVisitor->setIntersector(intersector);

        unsigned int mask = ~0u;
        mask &= ~(Mask_RenderToTexture | Mask_Sky | Mask_Debug | Mask_Effect | Mask_Water | Mask_SimpleWater
            | Mask_Groundcover);
        if (ignorePlayer)
            mask &= ~(Mask_Player);
        if (ignoreActors)
            mask &= ~(Mask_Actor | Mask_Player);
        if (ignoreTerrain)
            mask &= ~(Mask_Terrain);

        mIntersectionVisitor->setTraversalMask(mask);
        return mIntersectionVisitor;
    }

    RenderingManager::RayResult RenderingManager::castRay(const osg::Vec3f& origin, const osg::Vec3f& dest,
        bool ignorePlayer, bool ignoreActors, bool ignoreTerrain, std::span<const MWWorld::Ptr> ignoreList)
    {
        osg::ref_ptr<osgUtil::LineSegmentIntersector> intersector(
            new osgUtil::LineSegmentIntersector(osgUtil::LineSegmentIntersector::MODEL, origin, dest));
        intersector->setIntersectionLimit(osgUtil::LineSegmentIntersector::LIMIT_NEAREST);

        mRootNode->accept(*getIntersectionVisitor(intersector, ignorePlayer, ignoreActors, ignoreTerrain, ignoreList));

        return getIntersectionResult(intersector, mIntersectionVisitor, ignoreList);
    }

    RenderingManager::RayResult RenderingManager::castCameraToViewportRay(
        const float nX, const float nY, float maxDistance, bool ignorePlayer, bool ignoreActors, bool ignoreTerrain)
    {
        osg::ref_ptr<osgUtil::LineSegmentIntersector> intersector(new osgUtil::LineSegmentIntersector(
            osgUtil::LineSegmentIntersector::PROJECTION, nX * 2.f - 1.f, nY * (-2.f) + 1.f));

        osg::Vec3d dist(0.f, 0.f, -maxDistance);

        dist = dist * mViewer->getCamera()->getProjectionMatrix();

        osg::Vec3d end = intersector->getEnd();
        end.z() = dist.z();
        intersector->setEnd(end);
        intersector->setIntersectionLimit(osgUtil::LineSegmentIntersector::LIMIT_NEAREST);

        mViewer->getCamera()->accept(*getIntersectionVisitor(intersector, ignorePlayer, ignoreActors, ignoreTerrain));

        return getIntersectionResult(intersector, mIntersectionVisitor);
    }

    void RenderingManager::updatePtr(const MWWorld::Ptr& old, const MWWorld::Ptr& updated)
    {
        mObjects->updatePtr(old, updated);
        mActorsPaths->updatePtr(old, updated);
    }

    void RenderingManager::spawnEffect(VFS::Path::NormalizedView model, std::string_view texture,
        const osg::Vec3f& worldPosition, float scale, bool isMagicVFX, bool useAmbientLight, std::string_view effectId,
        bool loop)
    {
        mEffectManager->addEffect(model, texture, worldPosition, scale, isMagicVFX, useAmbientLight, effectId, loop);
    }

    void RenderingManager::removeEffect(std::string_view effectId)
    {
        mEffectManager->removeEffect(effectId);
    }

    void RenderingManager::notifyWorldSpaceChanged()
    {
        mEffectManager->clear();
        mWater->clearRipples();
    }

    void RenderingManager::clear()
    {
        mSky->setMoonColour(false);

        notifyWorldSpaceChanged();
        if (mObjectPaging)
            mObjectPaging->clear();
    }

    MWRender::Animation* RenderingManager::getAnimation(const MWWorld::Ptr& ptr)
    {
        if (mPlayerAnimation.get() && ptr == mPlayerAnimation->getPtr())
            return mPlayerAnimation.get();

        return mObjects->getAnimation(ptr);
    }

    const MWRender::Animation* RenderingManager::getAnimation(const MWWorld::ConstPtr& ptr) const
    {
        if (mPlayerAnimation.get() && ptr == mPlayerAnimation->getPtr())
            return mPlayerAnimation.get();

        return mObjects->getAnimation(ptr);
    }

    PostProcessor* RenderingManager::getPostProcessor()
    {
        return mPostProcessor;
    }

    void RenderingManager::setupPlayer(const MWWorld::Ptr& player)
    {
        if (!mPlayerNode)
        {
            mPlayerNode = new SceneUtil::PositionAttitudeTransform;
            mPlayerNode->setNodeMask(Mask_Player);
            mPlayerNode->setName("Player Root");
            mSceneRoot->addChild(mPlayerNode);
            SceneUtil::capActorLight(*mPlayerNode); // OT3-2871: in first person the hand and the torch
#ifdef __EMSCRIPTEN__
            countWebActorDraws(mPlayerNode); // OT3-1108: the player's body is an actor's draws too
#endif
        }

        mPlayerNode->setUserDataContainer(new osg::DefaultUserDataContainer);
        mPlayerNode->getUserDataContainer()->addUserObject(new PtrHolder(player));

        player.getRefData().setBaseNode(mPlayerNode);

        mWater->removeEmitter(player);
        mWater->addEmitter(player);
    }

    void RenderingManager::renderPlayer(const MWWorld::Ptr& player)
    {
        mOwnShadow = nullptr; // the old one's likeness
        mPlayerAnimation = new NpcAnimation(player, player.getRefData().getBaseNode(), mResourceSystem, 0,
            NpcAnimation::VM_Normal, mFirstPersonFieldOfView);

        mCamera->setAnimation(mPlayerAnimation.get());
        mCamera->attachTo(player);
    }

    void RenderingManager::rebuildPtr(const MWWorld::Ptr& ptr)
    {
        NpcAnimation* anim = nullptr;
        if (ptr == mPlayerAnimation->getPtr())
        {
            anim = mPlayerAnimation.get();
            mOwnShadow = nullptr; // another race or face: made anew from the new one
        }
        else
            anim = dynamic_cast<NpcAnimation*>(mObjects->getAnimation(ptr));
        if (anim)
        {
            anim->rebuild();
            if (mCamera->getTrackingPtr() == ptr)
            {
                mCamera->attachTo(ptr);
                mCamera->setAnimation(anim);
            }
        }
    }

    void RenderingManager::addWaterRippleEmitter(const MWWorld::Ptr& ptr)
    {
        mWater->addEmitter(ptr);
    }

    void RenderingManager::removeWaterRippleEmitter(const MWWorld::Ptr& ptr)
    {
        mWater->removeEmitter(ptr);
    }

    void RenderingManager::addWaterfall(const MWWorld::Ptr& ptr, std::string_view model)
    {
        mWater->addWaterfall(ptr, model);
    }

    void RenderingManager::emitWaterRipple(const osg::Vec3f& pos)
    {
        mWater->emitRipple(pos);
    }

    void RenderingManager::boltMoved(const osg::Vec3f& before, const osg::Vec3f& after)
    {
        mWater->boltMoved(before, after);
    }

    void RenderingManager::updateProjectionMatrix()
    {
        if (mNearClip < 0.0f)
            throw std::runtime_error("Near clip is less than zero");
        if (mViewDistance < mNearClip)
            throw std::runtime_error("Viewing distance is less than near clip");
        // OT3-1340 (U6): under water the far plane is the underwater fog's end plus a margin (the
        // refraction and reflection cameras are RELATIVE_RF and inherit this projection).
        const float farPlane = effectiveFar(mViewDistance, mUnderwaterFarCap, mNearClip);

        const int width = Settings::video().mResolutionX;
        const int height = Settings::video().mResolutionY;

        const double aspect = (height == 0) ? 1.0 : static_cast<double>(width) / height;
        const float fov = mFieldOfViewOverridden ? mFieldOfViewOverride : mFieldOfView;

        osg::Matrix unreversedProjectionMatrix = osg::Matrix::perspective(fov, aspect, mNearClip, farPlane);

        osg::Matrix projectionMatrix = SceneUtil::AutoDepth::isReversed()
            ? SceneUtil::getReversedZProjectionMatrixAsPerspective(fov, aspect, mNearClip, farPlane)
            : unreversedProjectionMatrix;

        if (width != 0 && height != 0)
        {
            double offsetX = (mProjectionOffset.x() / width) * 2.0;
            double offsetY = (mProjectionOffset.y() / height) * 2.0;

            const osg::Matrix translation = osg::Matrix::translate(offsetX, offsetY, 0.0);

            projectionMatrix.postMult(translation);
            unreversedProjectionMatrix.postMult(translation);
        }

        // We always set the cameras projection matrix to the un-reversed variant for correct frustum culling.
        mViewer->getCamera()->setProjectionMatrix(unreversedProjectionMatrix);

        mPerViewUniformStateUpdater->setProjectionMatrix(projectionMatrix);

        mSharedUniformStateUpdater->setNear(mNearClip);
        mSharedUniformStateUpdater->setFar(farPlane);

        if (Stereo::getStereo())
        {
            auto res = Stereo::Manager::instance().eyeResolution();
            setScreenRes(res.x(), res.y());
            Stereo::Manager::instance().setMasterProjectionMatrix(mPerViewUniformStateUpdater->getProjectionMatrix());
        }
#ifdef __EMSCRIPTEN__
        // OT3-3489: the shaders divide gl_FragCoord by this, so it is the size the scene is drawn at, not the canvas's.
        // resize() put that right, and the next new view distance, dive or field of view undid it.
        else if (mPostProcessor)
        {
            setScreenRes(mPostProcessor->renderWidth(), mPostProcessor->renderHeight());
        }
#endif
        else
        {
            setScreenRes(width, height);
        }

        // Since our fog is not radial yet, we should take FOV in account, otherwise terrain near viewing distance may
        // disappear. Limit FOV here just for sure, otherwise viewing distance can be too high.
        mTerrain->setViewDistance(getTerrainViewDistance(mViewDistance));

        if (mPostProcessor)
        {
            mPostProcessor->getStateUpdater()->setProjectionMatrix(mPerViewUniformStateUpdater->getProjectionMatrix());
            mPostProcessor->getStateUpdater()->setFov(fov);
        }
    }

    void RenderingManager::setScreenRes(int width, int height)
    {
        mSharedUniformStateUpdater->setScreenRes(static_cast<float>(width), static_cast<float>(height));
    }

    void RenderingManager::updateTextureFiltering()
    {
        mViewer->stopThreading();

        mResourceSystem->getSceneManager()->setFilterSettings(Settings::general().mTextureMagFilter,
            Settings::general().mTextureMinFilter, Settings::general().mTextureMipmap,
            static_cast<float>(Settings::general().mAnisotropy));

        mTerrain->updateTextureFiltering();
        mWater->processChangedSettings({});
#ifdef OMW_WEBGPU
        WebGpu::textureFiltersChanged();
#endif

        mViewer->startThreading();
    }

    void RenderingManager::updateAmbient()
    {
        osg::Vec4f color = mAmbientColor;

        if (mNightEyeFactor > 0.f)
            color += osg::Vec4f(0.7f, 0.7f, 0.7f, 0.0f) * mNightEyeFactor;

        // OT3-2884: the fourth number tells the shaders how much shape the ambient light has; 1 is none.
        mSunLight->setAmbient(osg::Vec4f(color.x(), color.y(), color.z(), 1.f + mShadeShape));

        mPostProcessor->getStateUpdater()->setAmbientColor(color);
        // Only a camera without the lights sees this one: no shape there. (A room's lift raises the colour's fourth number.)
        mStateUpdater->setAmbientColor(osg::Vec4f(color.x(), color.y(), color.z(), 1.f));
    }

    void RenderingManager::setFogColor(const osg::Vec4f& color)
    {
        mViewer->getCamera()->setClearColor(color);

        mStateUpdater->setFogColor(color);
    }

    RenderingManager::WorldspaceChunkMgr& RenderingManager::getWorldspaceChunkMgr(ESM::RefId worldspace)
    {
        auto existingChunkMgr = mWorldspaceChunks.find(worldspace);
        if (existingChunkMgr != mWorldspaceChunks.end())
            return existingChunkMgr->second;
        RenderingManager::WorldspaceChunkMgr newChunkMgr;

        const float lodFactor = Settings::terrain().mLodFactor;
        // OT3-1065 row 45: [Groundcover] procedural turns the groundcover path on by itself (no plugin).
        const bool proceduralGroundcover = Settings::groundcover().mProcedural;
        const bool groundcover = (Settings::groundcover().mEnabled || proceduralGroundcover)
            && worldspace == ESM::Cell::sDefaultWorldspaceId;
        const bool distantTerrain = Settings::terrain().mDistantTerrain;
        const double expiryDelay = Settings::cells().mCacheExpiryDelay;
        if (distantTerrain || groundcover)
        {
            const int compMapResolution = Settings::terrain().mCompositeMapResolution;
            const int compMapPower = Settings::terrain().mCompositeMapLevel;
            const float compMapLevel = static_cast<float>(std::pow(2, compMapPower));
            const int vertexLodMod = Settings::terrain().mVertexLodMod;
            const float maxCompGeometrySize = Settings::terrain().mMaxCompositeGeometrySize;
            const bool debugChunks = Settings::terrain().mDebugChunks;
            auto quadTreeWorld = std::make_unique<Terrain::QuadTreeWorld>(mSceneRoot, mRootNode, mResourceSystem,
                mTerrainStorage.get(), Mask_Terrain, Mask_PreCompile, Mask_Debug, compMapResolution, compMapLevel,
                lodFactor, vertexLodMod, maxCompGeometrySize, debugChunks, worldspace, expiryDelay);
            if (Settings::terrain().mObjectPaging)
            {
                newChunkMgr.mObjectPaging
                    = std::make_unique<ObjectPaging>(mResourceSystem->getSceneManager(), worldspace);
                quadTreeWorld->addChunkManager(newChunkMgr.mObjectPaging.get());
                mResourceSystem->addResourceManager(newChunkMgr.mObjectPaging.get());
            }
            if (groundcover)
            {
                const float groundcoverDistance = Settings::groundcover().mRenderingDistance;
                const float density = Settings::groundcover().mDensity;

                newChunkMgr.mGroundcover = std::make_unique<Groundcover>(
                    mResourceSystem->getSceneManager(), density, groundcoverDistance, mGroundCoverStore,
                    proceduralGroundcover ? mTerrainStorage.get() : nullptr,
                    Settings::groundcover().mWebGroundTint ? mTerrainStorage.get() : nullptr);
                quadTreeWorld->addChunkManager(newChunkMgr.mGroundcover.get());
                mResourceSystem->addResourceManager(newChunkMgr.mGroundcover.get());
            }
            newChunkMgr.mTerrain = std::move(quadTreeWorld);
        }
        else
            newChunkMgr.mTerrain = std::make_unique<Terrain::TerrainGrid>(mSceneRoot, mRootNode, mResourceSystem,
                mTerrainStorage.get(), Mask_Terrain, worldspace, expiryDelay, Mask_PreCompile, Mask_Debug);

        newChunkMgr.mTerrain->setTargetFrameRate(Settings::cells().mTargetFramerate);
        newChunkMgr.mTerrain->setViewDistance(getTerrainViewDistance(mViewDistance));
        newChunkMgr.mTerrain->enableHeightCullCallback(Settings::terrain().mWaterCulling);

        return mWorldspaceChunks.emplace(worldspace, std::move(newChunkMgr)).first->second;
    }

    void RenderingManager::reportStats() const
    {
        osg::Stats* stats = mViewer->getViewerStats();
        unsigned int frameNumber = mViewer->getFrameStamp()->getFrameNumber();
        if (stats->collectStats("resource"))
        {
            mTerrain->reportStats(frameNumber, stats);
        }
    }

    void RenderingManager::processChangedSettings(const Settings::CategorySettingVector& changed)
    {
        // Only perform a projection matrix update once if a relevant setting is changed.
        bool updateProjection = false;

        for (Settings::CategorySettingVector::const_iterator it = changed.begin(); it != changed.end(); ++it)
        {
            if (it->first == "Camera" && it->second == "field of view")
            {
                mFieldOfView = Settings::camera().mFieldOfView;
                updateProjection = true;
            }
            else if (it->first == "Video" && (it->second == "resolution x" || it->second == "resolution y"))
            {
                updateProjection = true;
            }
#ifdef __EMSCRIPTEN__
            else if (it->first == "Video" && it->second == "internal render scale")
            {
                // Scene render-scale (web): rebuild the post-processor's FBO chain at the new
                // fraction of the canvas. The canvas itself (and the GUI) does not change size.
                if (mPostProcessor)
                    mPostProcessor->resize();
            }
#endif
            else if (it->first == "Camera" && it->second == "viewing distance")
            {
                setViewDistance(Settings::camera().mViewingDistance);
            }
            else if (it->first == "General"
                && (it->second == "texture filter" || it->second == "texture mipmap" || it->second == "anisotropy"))
            {
                updateTextureFiltering();
            }
            else if (it->first == "Water")
            {
                mWater->processChangedSettings(changed);
            }
            else if (it->first == "Shaders"
                && (it->second == "minimum interior brightness" || it->second == "web room shape"
                    || it->second == "web room colour"))
            {
                if (MWMechanics::getPlayer().isInCell())
                    configureAmbient(*MWMechanics::getPlayer().getCell()->getCell());
            }
            else if (it->first == "Shaders"
                && (it->second == "force per pixel lighting" || it->second == "classic falloff"
                    || it->second == "clamp lighting"))
            {
                mViewer->stopThreading();

                auto defines = mResourceSystem->getSceneManager()->getShaderManager().getGlobalDefines();
                defines["forcePPL"] = Settings::shaders().mForcePerPixelLighting ? "1" : "0";
                defines["classicFalloff"] = Settings::shaders().mClassicFalloff ? "1" : "0";
                defines["clamp"] = Settings::shaders().mClampLighting ? "1" : "0";
                mResourceSystem->getSceneManager()->getShaderManager().setGlobalDefines(defines);
                if (auto* wgen = SceneUtil::WGen::hooks())
                    wgen->reread();

                if (MWMechanics::getPlayer().isInCell() && it->second == "classic falloff")
                    configureAmbient(*MWMechanics::getPlayer().getCell()->getCell());

                mViewer->startThreading();
            }
            else if (it->first == "Shaders"
                && (it->second == "light radius multiplier" || it->second == "maximum light distance"
                    || it->second == "light fade start" || it->second == "max lights"
                    || it->second == "clustered lighting" || it->second == "particle point lighting"))
            {
                if (MWMechanics::getPlayer().isInCell())
                    configureAmbient(*MWMechanics::getPlayer().getCell()->getCell());

                if (it->second == "max lights" || it->second == "clustered lighting"
                    || it->second == "particle point lighting")
                {
                    mViewer->stopThreading();

                    LightManagerUpdateVisitor visitor;
                    mViewer->getSceneData()->accept(visitor);

                    auto defines = mResourceSystem->getSceneManager()->getShaderManager().getGlobalDefines();
                    for (const auto& [name, key] : getLightRoot()->getLightDefines())
                        defines[name] = key;
                    defines["particlePointLighting"] = Settings::shaders().mParticlePointLighting ? "1" : "0";
                    mResourceSystem->getSceneManager()->getShaderManager().setGlobalDefines(defines);
                    if (auto* wgen = SceneUtil::WGen::hooks())
                        wgen->reread();

                    mStateUpdater->reset();

                    mViewer->startThreading();
                }
            }
            else if (it->first == "Video" && it->second == "antialiasing")
            {
#ifdef __EMSCRIPTEN__
                // Hardware MSAA can't run under post-processing on WebGL2: PP needs a sampleable depth
                // texture, and WebGL2 forbids resolving a multisampled depth buffer into one, so the
                // scene is forced single-sample under PP (postprocessor.cpp) and the sample count is a
                // no-op. So on the web the Options "Antialiasing (SSAA)" dropdown drives SSAA
                // (supersampling) instead: render at factor× and let the browser box-downscale. The
                // dropdown stores {0,2,4} (Off / 1.5× / 2×); map those to the supersample factor
                // {1.0, 1.5, 2.0}. Capped at 2× (measured free at 60fps — CPU-bound, GPU absorbs the
                // 4× fragments). The JS bridge resizes the drawing buffer live via omw_set_resolution.
                const int n = Settings::video().mAntialiasing;
                const double factor = n >= 4 ? 2.0 : n >= 2 ? 1.5 : 1.0;
                emscripten_run_script(("if(window.__omwSetSSAA)window.__omwSetSSAA(" + std::to_string(factor) + ")").c_str());
#else
                // Live MSAA change (Options anti-aliasing dropdown) — rebuild the render FBOs with
                // the new sample count instead of requiring a restart.
                mPostProcessor->setSamples(Settings::video().mAntialiasing);
#endif
            }
            else if (it->first == "Post Processing" && it->second == "edge antialiasing")
            {
                // OT3-1068: the edge anti-aliasing pass, on or off with no reload (Options checkbox).
                mPostProcessor->setEdgeAntialiasing(Settings::postProcessing().mEdgeAntialiasing);
            }
            else if (it->first == "Post Processing" && it->second == "enabled")
            {
                if (Settings::postProcessing().mEnabled)
                    mPostProcessor->enable();
                else
                {
                    mPostProcessor->disable();
                    if (auto* hud = MWBase::Environment::get().getWindowManager()->getPostProcessorHud())
                        hud->setVisible(false);
                }
            }
        }

        if (updateProjection)
        {
            updateProjectionMatrix();
        }
    }

    float RenderingManager::getTerrainViewDistance(float viewDistance) const
    {
        // OT3-2665: not a wolf's wide view: the land would be made anew at the change, for corners the round fog has closed.
        const float distanceMult = std::cos(osg::DegreesToRadians(std::min(mFieldOfView, 140.f)) / 2.f);
        return viewDistance * (distanceMult ? 1.f / distanceMult : 1.f);
    }

    MWMP::TerrainReach RenderingManager::getTerrainReach(ESM::RefId worldspace, float viewDistance) const
    {
        MWMP::TerrainReach reach;
        if (!Settings::terrain().mDistantTerrain)
            return reach;
        reach.mDistance = getTerrainViewDistance(viewDistance);
        reach.mLodFactor = Settings::terrain().mLodFactor;
        reach.mMinSize = ESM::isEsm4Ext(worldspace) ? 1 / 2.f : 1 / 8.f; // as Terrain::QuadTreeWorld
        mTerrainStorage->getBounds(reach.mMinX, reach.mMaxX, reach.mMinY, reach.mMaxY, worldspace);
        return reach;
    }

    void RenderingManager::setViewDistance(float distance, bool delay, bool glide)
    {
        mViewDistance = distance;
        if (glide)
            mFogViewDistance.set(distance);
        else
            mFogViewDistance.snap(distance);

        if (delay)
        {
            mUpdateProjectionMatrix = true;
            return;
        }

        updateProjectionMatrix();
    }

    float RenderingManager::getTerrainHeightAt(const osg::Vec3f& pos, ESM::RefId worldspace)
    {
        return getWorldspaceChunkMgr(worldspace).mTerrain->getHeightAt(pos);
    }

    void RenderingManager::overrideFieldOfView(float val)
    {
        if (mFieldOfViewOverridden != true || mFieldOfViewOverride != val)
        {
            mFieldOfViewOverridden = true;
            mFieldOfViewOverride = val;
            updateProjectionMatrix();
        }
    }

    void RenderingManager::setFieldOfView(float val)
    {
        mFieldOfView = val;
        mUpdateProjectionMatrix = true;
    }

    float RenderingManager::getFieldOfView() const
    {
        return mFieldOfViewOverridden ? mFieldOfViewOverride : mFieldOfView;
    }

    osg::Vec3f RenderingManager::getHalfExtents(const MWWorld::ConstPtr& object) const
    {
        osg::Vec3f halfExtents(0, 0, 0);
        VFS::Path::Normalized modelName(object.getClass().getCorrectedModel(object));
        if (modelName.empty())
            return halfExtents;

        osg::ref_ptr<const osg::Node> node = mResourceSystem->getSceneManager()->getTemplate(modelName);
        osg::ComputeBoundsVisitor computeBoundsVisitor;
        computeBoundsVisitor.setTraversalMask(~(MWRender::Mask_ParticleSystem | MWRender::Mask_Effect));
        const_cast<osg::Node*>(node.get())->accept(computeBoundsVisitor);
        osg::BoundingBox bounds = computeBoundsVisitor.getBoundingBox();

        if (bounds.valid())
        {
            halfExtents[0] = std::abs(bounds.xMax() - bounds.xMin()) / 2.f;
            halfExtents[1] = std::abs(bounds.yMax() - bounds.yMin()) / 2.f;
            halfExtents[2] = std::abs(bounds.zMax() - bounds.zMin()) / 2.f;
        }

        return halfExtents;
    }

    osg::BoundingBox RenderingManager::getCullSafeBoundingBox(const MWWorld::Ptr& ptr) const
    {
        if (ptr.isEmpty())
            return {};

        osg::ref_ptr<SceneUtil::PositionAttitudeTransform> rootNode = ptr.getRefData().getBaseNode();

        // Recalculate bounds on the ptr's template when the object is not loaded or is loaded but paged
        MWWorld::Scene* worldScene = MWBase::Environment::get().getWorldScene();
        if (!rootNode || worldScene->isPagedRef(ptr))
        {
            const VFS::Path::Normalized model(ptr.getClass().getCorrectedModel(ptr));

            if (model.empty())
                return {};

            rootNode = new SceneUtil::PositionAttitudeTransform;
            // Hack even used by osg internally, osg's NodeVisitor won't accept const qualified nodes
            rootNode->addChild(const_cast<osg::Node*>(mResourceSystem->getSceneManager()->getTemplate(model).get()));

            const float refScale = ptr.getCellRef().getScale();
            rootNode->setScale({ refScale, refScale, refScale });
            const auto& rotation = ptr.getCellRef().getPosition().rot;
            if (!ptr.getClass().isActor())
                rootNode->setAttitude(osg::Quat(rotation[0], osg::Vec3(-1, 0, 0))
                    * osg::Quat(rotation[1], osg::Vec3(0, -1, 0)) * osg::Quat(rotation[2], osg::Vec3(0, 0, -1)));
            rootNode->setPosition(ptr.getCellRef().getPosition().asVec3());

            osg::ref_ptr<Animation> animation = nullptr;

            if (ptr.getClass().isNpc())
            {
                rootNode->setNodeMask(Mask_Actor);
                animation = new NpcAnimation(ptr, osg::ref_ptr<osg::Group>(rootNode), mResourceSystem);
            }
        }

        SceneUtil::CullSafeBoundsVisitor computeBounds;
        computeBounds.setTraversalMask(~(MWRender::Mask_ParticleSystem | MWRender::Mask_Effect));
        rootNode->accept(computeBounds);

        return computeBounds.mBoundingBox;
    }

    void RenderingManager::resetFieldOfView()
    {
        if (mFieldOfViewOverridden == true)
        {
            mFieldOfViewOverridden = false;

            updateProjectionMatrix();
        }
    }
    void RenderingManager::exportSceneGraph(
        const MWWorld::Ptr& ptr, const std::filesystem::path& filename, const std::string& format)
    {
        osg::Node* node = mViewer->getSceneData();
        if (!ptr.isEmpty())
            node = ptr.getRefData().getBaseNode();

        SceneUtil::writeScene(node, filename, format);
    }

    LandManager* RenderingManager::getLandManager() const
    {
        return mTerrainStorage->getLandManager();
    }

    void RenderingManager::updateActorPath(const MWWorld::ConstPtr& actor, const std::deque<osg::Vec3f>& path,
        const DetourNavigator::AgentBounds& agentBounds, const osg::Vec3f& start, const osg::Vec3f& end) const
    {
        mActorsPaths->update(actor, path, agentBounds, start, end, mNavigator.getSettings());
    }

    void RenderingManager::removeActorPath(const MWWorld::ConstPtr& actor) const
    {
        mActorsPaths->remove(actor);
    }

    void RenderingManager::setNavMeshNumber(const std::size_t value)
    {
        mNavMeshNumber = value;
    }

    void RenderingManager::updateNavMesh()
    {
        if (!mNavMesh->isEnabled())
            return;

        const auto navMeshes = mNavigator.getNavMeshes();

        auto it = navMeshes.begin();
        for (std::size_t i = 0; it != navMeshes.end() && i < mNavMeshNumber; ++i)
            ++it;
        if (it == navMeshes.end())
        {
            mNavMesh->reset();
        }
        else
        {
            try
            {
                mNavMesh->update(it->second, mNavMeshNumber, mNavigator.getSettings());
            }
            catch (const std::exception& e)
            {
                Log(Debug::Error) << "NavMesh render update exception: " << e.what();
            }
        }
    }

    void RenderingManager::updateRecastMesh()
    {
        if (!mRecastMesh->isEnabled())
            return;

        mRecastMesh->update(mNavigator.getRecastMeshTiles(), mNavigator.getSettings());
    }

    void RenderingManager::setActiveGrid(const osg::Vec4i& grid)
    {
        mTerrain->setActiveGrid(grid);
    }
    bool RenderingManager::pagingEnableObject(int type, const MWWorld::ConstPtr& ptr, bool enabled)
    {
        if (!ptr.isInCell() || !ptr.getCell()->isExterior() || !mObjectPaging)
            return false;
        if (mObjectPaging->enableObject(type, ptr.getCellRef().getRefNum(), ptr.getCellRef().getPosition().asVec3(),
                osg::Vec2i(ptr.getCell()->getCell()->getGridX(), ptr.getCell()->getCell()->getGridY()), enabled))
        {
            mTerrain->rebuildViews();
            return true;
        }
        return false;
    }
    void RenderingManager::pagingBlacklistObject(int type, const MWWorld::ConstPtr& ptr)
    {
        if (!ptr.isInCell() || !ptr.getCell()->isExterior() || !mObjectPaging)
            return;
        ESM::RefNum refnum = ptr.getCellRef().getRefNum();
        if (!refnum.hasContentFile())
            return;
        if (mObjectPaging->blacklistObject(type, refnum, ptr.getCellRef().getPosition().asVec3(),
                osg::Vec2i(ptr.getCell()->getCell()->getGridX(), ptr.getCell()->getCell()->getGridY())))
            mTerrain->rebuildViews();
    }
    bool RenderingManager::pagingAsksScripts() const
    {
        return mObjectPaging != nullptr && Settings::terrain().mObjectPagingScriptState;
    }

    bool RenderingManager::pagingSetSelfStates(std::map<ESM::RefId, bool> hiddenByScript)
    {
        if (!pagingAsksScripts() || !mObjectPaging->setSelfStates(std::move(hiddenByScript)))
            return false;
        mTerrain->rebuildViews();
        return true;
    }

    bool RenderingManager::pagingCellLeft(const MWWorld::CellStore& cell)
    {
        if (!pagingAsksScripts() || !cell.isExterior())
            return false;
        std::vector<ObjectPaging::LeftObject> objects;
        const auto add = [&](const auto& list) {
            for (const auto& ref : list.mList)
                if (!ref.mBase->mScript.empty() && !ref.isDeleted())
                    objects.push_back({ ref.mBase->mScript, ref.mRef.getPosition().asVec3(), !ref.mData.isEnabled() });
        };
        add(cell.getReadOnlyActivators());
        add(cell.getReadOnlyDoors());
        if (Settings::terrain().mObjectPagingLamps)
            add(cell.getReadOnlyLights());
        const osg::Vec2i position(cell.getCell()->getGridX(), cell.getCell()->getGridY());
        if (!mObjectPaging->cellLeft(position, objects))
            return false;
        mTerrain->rebuildViews();
        return true;
    }

    bool RenderingManager::pagingUnlockCache()
    {
        if (mObjectPaging && mObjectPaging->unlockCache())
        {
            mTerrain->rebuildViews();
            return true;
        }
        return false;
    }
    void RenderingManager::getPagedRefnums(const osg::Vec4i& activeGrid, std::vector<ESM::RefNum>& out)
    {
        if (mObjectPaging)
            mObjectPaging->getPagedRefnums(activeGrid, out);
    }

    void RenderingManager::setNavMeshMode(Settings::NavMeshRenderMode value)
    {
        mNavMesh->setMode(value);
    }
}
