// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "lightmanager.hpp"
#include "lightcut.hpp"
#include "webclamps.hpp"

#include <algorithm>
#include <cstdint>
#include <cstring>

#include <osgUtil/CullVisitor>

#include <components/debug/debuglog.hpp>
#include <components/misc/constants.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/glextensions.hpp>
#include <components/sceneutil/util.hpp>
#include <components/settings/values.hpp>
#include <components/shader/shadermanager.hpp>

#include "memorybarrier.hpp"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

namespace
{
    void configurePosition(osg::Matrixf& mat, const osg::Vec4& pos)
    {
        mat(0, 0) = pos.x();
        mat(0, 1) = pos.y();
        mat(0, 2) = pos.z();
    }

    void configureAmbient(osg::Matrixf& mat, const osg::Vec4& color)
    {
        mat(1, 0) = color.r();
        mat(1, 1) = color.g();
        mat(1, 2) = color.b();
    }

    void configureDiffuse(osg::Matrixf& mat, const osg::Vec4& color)
    {
        mat(2, 0) = color.r();
        mat(2, 1) = color.g();
        mat(2, 2) = color.b();
    }

    void configureSpecular(osg::Matrixf& mat, const osg::Vec4& color)
    {
        mat(3, 0) = color.r();
        mat(3, 1) = color.g();
        mat(3, 2) = color.b();
        mat(3, 3) = color.a();
    }

    void configureAttenuation(osg::Matrixf& mat, float c, float l, float q, float r)
    {
        mat(0, 3) = c;
        mat(1, 3) = l;
        mat(2, 3) = q;
        mat(3, 3) = r;
    }
}

namespace
{
    // OT3-1049: the light-list StateSet cache key: the view matrix's 16 values as raw bits, then the
    // light-source ids in list order.
    std::vector<int> lightListStateSetKey(const osg::Matrix& view, const SceneUtil::LightManager::LightList& list)
    {
        constexpr std::size_t viewInts = 16 * sizeof(osg::Matrix::value_type) / sizeof(int);
        std::vector<int> key(viewInts);
        std::memcpy(key.data(), view.ptr(), viewInts * sizeof(int));
        key.reserve(viewInts + list.size());
        for (const auto* bound : list)
            key.push_back(bound->mLightSource->getId());
        return key;
    }

    bool sameView(const osg::Matrix& a, const osg::Matrix& b)
    {
        return std::memcmp(a.ptr(), b.ptr(), 16 * sizeof(osg::Matrix::value_type)) == 0;
    }

    // OT3-1513 (SG1): the stable cache key: the cull's camera (pointer bits), its view slot this frame, then the
    // light-source ids in list order. No view-matrix bits, so a moving camera keeps its entries.
    std::vector<int> stableLightSetKey(
        const osg::Camera* camera, int slot, const SceneUtil::LightManager::LightList& list)
    {
        const auto bits = reinterpret_cast<std::uintptr_t>(camera);
        constexpr std::size_t ptrInts = (sizeof(bits) + sizeof(int) - 1) / sizeof(int);
        std::vector<int> key(ptrInts + 1, 0);
        std::memcpy(key.data(), &bits, sizeof(bits));
        key[ptrInts] = slot;
        key.reserve(ptrInts + 1 + list.size());
        for (const auto* bound : list)
            key.push_back(bound->mLightSource->getId());
        return key;
    }

#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)
    // OT3-1071: window.__omwLightStats, read per frame by the draw-up scenarios (drawup.mjs
    // FRAME_STATE). OT3-1105: TEST builds only (OMW_TEST_HOOKS, configure-openmw.sh); a release
    // engine carries no counters and no EM_ASM (deploy/lib/verify-images.sh checks openmw.js).
    // Running totals since boot, published every 4th frame from update():
    //   lists     light lists picked (one per lit node per frame and view);
    //   lit       of those, the ones that got at least one light (the drawables lit);
    //   overflow  of those, the ones with more candidates than max lights (a cut was made);
    //   changed   overflowing picks of the main view whose winners differ from the node's last
    //             frame: a lamp switched on or off on that object (the pop the cut must not make
    //             while nothing in the world moved);
    //   repicks   picks for a second view in the same frame (OT3-1049: the water reflection, the map);
    //   maxCand   the most candidates one node had since the last publish;
    //   stateSets (not a total) the distinct light-list StateSets the frame before the publish
    //             built (getLightListStateSet's cache: one per distinct set of lamps and view).
    struct WebLightStats
    {
        double mLists = 0, mLit = 0, mOverflow = 0, mChanged = 0, mRepicks = 0;
        unsigned mMaxCandidates = 0;
    };
    WebLightStats sWebLightStats;
#endif
}

namespace SceneUtil
{
    static int sLightId = 0;

#ifdef __EMSCRIPTEN__
    // WebGL2/ANGLE reads struct-member uniforms (sun.ambient …) as 0, which zeroed the per-cell
    // ambient floor (black interiors) and the directional sun. The GLES shaders (@useGLES) swap
    // `uniform DirectionalLight sun` for flat sun_* uniforms + a reconstructing macro, so feed the
    // flat names here.
#define OMW_SUN_UNIFORM(member) ("sun_" member)
#else
#define OMW_SUN_UNIFORM(member) ("sun." member)
#endif

    void configureStateSetSunOverride(const osg::Light* light, osg::StateSet* stateset, int mode)
    {
        stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("position"), light->getPosition()), mode);
        stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("diffuse"), light->getDiffuse()), mode);
        stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("ambient"), light->getAmbient()), mode);
        stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("specular"), light->getSpecular()), mode);
    }

    void configureSunAmbientOverride(const osg::Vec4f& ambient, osg::StateSet* stateset)
    {
        stateset->getOrCreateUniform(OMW_SUN_UNIFORM("ambient"), osg::Uniform::FLOAT_VEC4)->set(ambient);
    }

    static bool sFlameGlow = false;

    void capEffectLight([[maybe_unused]] osg::StateSet* stateset)
    {
#ifdef __EMSCRIPTEN__
        // OT3-2749: 2 = the whole light sum stops at 1 (lib/light/clamp.glsl), whatever the cell's own value is.
        if (Settings::shaders().mWebParticleClamp)
            stateset->getOrCreateUniform("webDayCap", osg::Uniform::FLOAT)->set(sFlameGlow ? WebClamps::sSpellGlow : 2.f);
#endif
    }

    void setFlameGlow(bool on)
    {
        sFlameGlow = on;
    }

    void glowFlame(osg::StateSet* stateset, bool added, float size)
    {
        if (sFlameGlow)
            stateset->getOrCreateUniform("webDayCap", osg::Uniform::FLOAT)->set(WebClamps::flameGlow(added, size));
    }

#ifdef __EMSCRIPTEN__
    namespace
    {
        osg::Uniform* actorLightCap()
        {
            static const osg::ref_ptr<osg::Uniform> sCap = [] {
                osg::ref_ptr<osg::Uniform> cap = new osg::Uniform("webDayCap", WebClamps::actorCapLevel(0.f));
                cap->setDataVariance(osg::Object::DYNAMIC);
                return cap;
            }();
            return sCap;
        }
    }
#endif

    void capActorLight([[maybe_unused]] osg::Node& body)
    {
#ifdef __EMSCRIPTEN__
        if (Settings::shaders().mWebPeopleCap)
            body.getOrCreateStateSet()->addUniform(actorLightCap());
#endif
    }

    void setActorLightCap([[maybe_unused]] float sceneLevel)
    {
#ifdef __EMSCRIPTEN__
        actorLightCap()->set(WebClamps::actorCapLevel(sceneLevel));
#endif
    }

    LightManager* findLightManager(const osg::NodePath& path)
    {
        for (size_t i = 0; i < path.size(); ++i)
        {
            if (LightManager* lightManager = dynamic_cast<LightManager*>(path[i]))
                return lightManager;
        }
        return nullptr;
    }

    // Set on a LightSource. Adds the light source to its light manager for the current frame.
    // This allows us to keep track of the current lights in the scene graph without tying creation & destruction to the
    // manager.
    class CollectLightCallback : public NodeCallback<CollectLightCallback>
    {
    public:
        CollectLightCallback()
            : mLightManager(nullptr)
        {
        }

        CollectLightCallback(const CollectLightCallback& copy, const osg::CopyOp& copyop)
            : NodeCallback<CollectLightCallback>(copy, copyop)
            , mLightManager(nullptr)
        {
        }

        META_Object(SceneUtil, CollectLightCallback)

        void operator()(osg::Node* node, osg::NodeVisitor* nv)
        {
            if (!mLightManager)
            {
                mLightManager = findLightManager(nv->getNodePath());

                if (!mLightManager)
                    throw std::runtime_error("can't find parent LightManager");
            }

            mLightManager->addLight(
                static_cast<LightSource*>(node), osg::computeLocalToWorld(nv->getNodePath()), nv->getTraversalNumber());

            traverse(node, nv);
        }

    private:
        LightManager* mLightManager;
    };

    // Set on a LightManager. Clears the data from the previous frame.
    class LightManagerUpdateCallback : public SceneUtil::NodeCallback<LightManagerUpdateCallback>
    {
    public:
        void operator()(osg::Node* node, osg::NodeVisitor* nv)
        {
            LightManager* lightManager = static_cast<LightManager*>(node);
            lightManager->update(nv->getTraversalNumber());

            traverse(node, nv);
        }
    };

    namespace
    {
        /// Whether left and right are swapped, as in a reflection.
        bool isMirrored(const osg::Matrix& m)
        {
            const osg::Vec3d x(m(0, 0), m(0, 1), m(0, 2)), y(m(1, 0), m(1, 1), m(1, 2)), z(m(2, 0), m(2, 1), m(2, 2));
            return (x ^ y) * z < 0.0;
        }
    }

    LightManagerCullCallback::LightManagerCullCallback(const LightSettings& settings)
        : mGridSizeX(settings.mClusteredGridSize.x())
        , mGridSizeY(settings.mClusteredGridSize.y())
        , mGridSizeZ(settings.mClusteredGridSize.z())
        , mNumClusters(mGridSizeX * mGridSizeY * mGridSizeZ)
        , mWorkGroupSize(settings.mClusteredWorkGroupSize)
    {
    }

    void LightManagerCullCallback::operator()(LightManager* node, osgUtil::CullVisitor* cv)
    {
        if (!(cv->getTraversalMask() & node->getLightingMask()))
        {
            traverse(node, cv);
            return;
        }

        const size_t frame = cv->getTraversalNumber();
        const size_t frameId = frame % 2;

        auto& cache = mCache[cv->getCurrentCamera()];

        float clusterFar = node->getPointLightFadeEnd();

        // TODO: We will need to rethink this once distant lights are a thing.
        if (clusterFar == 0.f)
            clusterFar = Constants::CellSizeInUnits;

        bool rebuildCluster = false;

        if (node->getClusteredLighting())
        {
            auto& clusterNode = cache.mClusterComputeNode[frameId];
            auto& cullNode = cache.mCullComputeNode[frameId];

            if (!clusterNode || !cullNode)
            {
                if (!node->getResourceSystem())
                    throw std::runtime_error("Resource system must be defined");

                auto& shaderManager = node->getResourceSystem()->getSceneManager()->getShaderManager();

                clusterNode = new osg::DispatchCompute;
                clusterNode->setCullingActive(false);
                clusterNode->getOrCreateStateSet()->addUniform(
                    new osg::Uniform("inverseProjectionMatrix", osg::Matrixf{}));
                clusterNode->getOrCreateStateSet()->setAttribute(
                    shaderManager.getProgram(
                        nullptr, shaderManager.getShader("core/lighting/cluster.comp", {}, osg::Shader::COMPUTE)),
                    osg::StateAttribute::ON);
                clusterNode->setDrawCallback(new MemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT));

                cullNode = new osg::DispatchCompute;
                cullNode->setCullingActive(false);
                cullNode->getOrCreateStateSet()->setAttribute(
                    shaderManager.getProgram(nullptr,
                        shaderManager.getShader("core/lighting/cull.comp",
                            {
                                { "workGroupSize", std::to_string(mWorkGroupSize) },
                                { "maxLightsPerCluster", std::to_string(mMaxLightsPerCluster) },
                            },
                            osg::Shader::COMPUTE)),
                    osg::StateAttribute::ON);

                cullNode->setComputeGroups(mNumClusters, 1, 1);
                cullNode->setDrawCallback(new MemoryBarrier(GL_SHADER_STORAGE_BARRIER_BIT));
            }

            // Ensure we rebuild the cluster grid only when the projection matrix changes
            rebuildCluster = cache.clusterFar != clusterFar || cache.mProjection[frameId] != *cv->getProjectionMatrix();

            cache.clusterFar = clusterFar;
            cache.mProjection[frameId] = *cv->getProjectionMatrix();

            if (rebuildCluster)
            {
                // When reverse-z is enabled ensure we pass in the "unreversed" projection matrix.
                // This just makes all the maths constant and easier to deal with in general.
                // We also work with a projection matrix with a far plane detached from the current camera.
                double fovy, aspectRatio, near, _;
                cache.mProjection[frameId].getPerspective(fovy, aspectRatio, near, _);

                const osg::Matrixd projection = osg::Matrixd::perspective(fovy, aspectRatio, near, clusterFar);

                clusterNode->setComputeGroups(mGridSizeX, mGridSizeY, mGridSizeZ);
                clusterNode->getStateSet()
                    ->getUniform("inverseProjectionMatrix")
                    ->set(osg::Matrixf::inverse(projection));
            }
        }

        // OT3-2413: (the clustered path's buffers take turns with it)
        const size_t stateId = node->isSingleBuffered() && !node->getClusteredLighting() ? 0 : frameId;
        auto& stateset = cache.mStateSet[stateId];

        if (!stateset)
        {
            stateset = new osg::StateSet;
            stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("position"), osg::Vec4f{}));
            stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("diffuse"), osg::Vec4f{}));
            stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("ambient"), osg::Vec4f{}));
            stateset->addUniform(new osg::Uniform(OMW_SUN_UNIFORM("specular"), osg::Vec4f{}));

            if (node->getClusteredLighting())
            {
                stateset->addUniform(new osg::Uniform("clusterFar", clusterFar));
                stateset->addUniform(new osg::Uniform("gridSize",
                    osg::Vec3f(static_cast<float>(mGridSizeX), static_cast<float>(mGridSizeY),
                        static_cast<float>(mGridSizeZ))));

                const int maxLightIndices = mMaxLightsPerCluster * mNumClusters;

                osg::ref_ptr<osg::UByteArray> clusterData = new osg::UByteArray(sizeof(Cluster) * mNumClusters);
                clusterData->setBufferObject(new osg::ShaderStorageBufferObject);
                cache.mClusterSSBB
                    = new osg::ShaderStorageBufferBinding(1, clusterData, 0, clusterData->getTotalDataSize());

                for (size_t i = 0; i < cache.mPointLightSSBB.size(); ++i)
                {
                    cache.mGPULights[i] = new osg::BufferTemplate<std::vector<PointLight>>();
                    cache.mGPULights[i]->setBufferObject(new osg::ShaderStorageBufferObject);

                    cache.mPointLightSSBB[i] = new osg::ShaderStorageBufferBinding(
                        2, cache.mGPULights[i], 0, cache.mGPULights[i]->getTotalDataSize());

                    osg::ref_ptr<osg::UIntArray> gridData = new osg::UIntArray(mNumClusters * 2);
                    gridData->setBufferObject(new osg::ShaderStorageBufferObject);
                    cache.mLightGridSSBB[i]
                        = new osg::ShaderStorageBufferBinding(3, gridData, 0, gridData->getTotalDataSize());

                    osg::ref_ptr<osg::UIntArray> indexData = new osg::UIntArray(maxLightIndices);
                    indexData->setBufferObject(new osg::ShaderStorageBufferObject);
                    cache.mLightIndexListSSBB[i]
                        = new osg::ShaderStorageBufferBinding(4, indexData, 0, indexData->getTotalDataSize());

                    osg::ref_ptr<osg::UIntArray> counterData = new osg::UIntArray(1);
                    counterData->setBufferObject(new osg::ShaderStorageBufferObject);
                    cache.mLightIndexCounterSSBB[i]
                        = new osg::ShaderStorageBufferBinding(5, counterData, 0, counterData->getTotalDataSize());
                }
            }
        }

        if (frame != cache.mLastFrameNumber)
        {
            cache.mLastFrameNumber = frame;

            const auto& sun = node->getSunlight();

            // Don't use Camera::getViewMatrix, that one might be relative to another camera!
            const osg::RefMatrix* viewMatrix = cv->getCurrentRenderStage()->getInitialViewMatrix();

            stateset->getUniform(OMW_SUN_UNIFORM("position"))->set(sun->getPosition() * (*viewMatrix));
            stateset->getUniform(OMW_SUN_UNIFORM("diffuse"))->set(sun->getDiffuse());
            // OT3-2884: the shaders find the sky by the main camera's matrix, which is upside down in the water's mirror
            // (lib/light/skylight.glsl skyOverhead). 1 = the ambient light has no shape, and nobody asks.
            osg::Vec4f ambient = sun->getAmbient();
            if (ambient.w() != 1.f && isMirrored(*viewMatrix))
                ambient.w() = -ambient.w();
            stateset->getUniform(OMW_SUN_UNIFORM("ambient"))->set(ambient);
            stateset->getUniform(OMW_SUN_UNIFORM("specular"))->set(sun->getSpecular());

            if (node->getClusteredLighting())
            {
                if (rebuildCluster)
                {
                    stateset->getUniform("clusterFar")->set(clusterFar);
                    stateset->getUniform("gridSize")
                        ->set(osg::Vec3f(static_cast<float>(mGridSizeX), static_cast<float>(mGridSizeY),
                            static_cast<float>(mGridSizeZ)));
                }

                stateset->setAttribute(cache.mPointLightSSBB[frameId]);
                stateset->setAttribute(cache.mClusterSSBB);
                stateset->setAttribute(cache.mLightGridSSBB[frameId]);
                stateset->setAttribute(cache.mLightIndexListSSBB[frameId]);
                stateset->setAttribute(cache.mLightIndexCounterSSBB[frameId]);

                cache.mGPULights[frameId]->getData().clear();

                for (const auto& bound : node->getLightsInViewSpace(cv, viewMatrix, frame))
                {
                    if (bound.mCulled)
                        continue;

                    const auto& light = bound.mLightSource->getLight(frame);
                    auto gpuLight = PointLight{
                        .mPosition = light->getPosition() * (*viewMatrix),
                        .mDiffuse = light->getDiffuse(),
                        .mAmbient = light->getAmbient(),
                        .mSpecular = light->getSpecular(),
                        .mConstant = light->getConstantAttenuation(),
                        .mLinear = light->getLinearAttenuation(),
                        .mQuadratic = light->getQuadraticAttenuation(),
                        .mRadius = bound.mLightSource->getRadius() * node->getPointLightRadiusMultiplier(),
                    };

                    cache.mGPULights[frame % 2]->getData().push_back(gpuLight);
                }

                // Always add a dummy light, SSBO can't have zero size
                auto& lights = cache.mGPULights[frameId]->getData();
                if (lights.empty())
                    lights.emplace_back();

                cache.mPointLightSSBB[frameId]->setSize(cache.mGPULights[frameId]->getTotalDataSize());
                cache.mGPULights[frameId]->dirty();

                static_cast<osg::UIntArray*>(cache.mLightIndexCounterSSBB[frameId]->getBufferData())->at(0) = 0;
                static_cast<osg::UIntArray*>(cache.mLightIndexCounterSSBB[frameId]->getBufferData())->dirty();
            }
        }

        cv->pushStateSet(stateset);
        if (rebuildCluster)
            cache.mClusterComputeNode[frameId]->accept(*cv);
        if (node->getClusteredLighting())
            cache.mCullComputeNode[frameId]->accept(*cv);
        traverse(node, cv);
        cv->popStateSet();

        if (node->getPPLightsBuffer() && cv->getCurrentCamera()->getName() == Constants::SceneCamera)
            node->getPPLightsBuffer()->updateCount(frame);
    }

    LightManager::LightManager(const LightSettings& settings, Resource::ResourceSystem* resourceSystem)
        : mResourceSystem(resourceSystem)
        , mLightingMask(~0u)
        , mSun(nullptr)
        , mPointLightRadiusMultiplier(1.f)
        , mPointLightFadeEnd(0.f)
        , mPointLightFadeStart(0.f)
    {
        osg::GLExtensions* exts = SceneUtil::glExtensionsReady() ? &SceneUtil::getGLExtensions() : nullptr;
        // In theory the two extensions should allow us to use SSBO and std430 layout in version 120
        //  1. GL_ARB_shader_storage_buffer_object
        //  2. GL_ARB_shading_language_420pack
        // However, this is not the case in practice and is known to be broken on at least Mesa drivers.
        bool supportsSSBO = exts && static_cast<int>(exts->glslLanguageVersion * 100) >= 430;

        mSupportsClustered = supportsSSBO;

        setUpdateCallback(new LightManagerUpdateCallback);

        mCullCallback = new LightManagerCullCallback(settings);
        addCullCallback(mCullCallback);

        static bool hasLoggedWarnings = false;

        if (settings.mClusteredLighting && !hasLoggedWarnings)
        {
            if (!supportsSSBO)
                Log(Debug::Warning) << "GLSL 430 or higher not supported: disabling clustered lighting";
            hasLoggedWarnings = true;
        }

        if (settings.mClusteredLighting && mSupportsClustered)
            initClustered();
        else
            initPerObjectUniform(settings.mMaxLights);

        getOrCreateStateSet()->addUniform(new osg::Uniform("PointLightCount", 0));

        updateSettings(settings.mLightRadiusMultiplier, settings.mMaximumLightDistance, settings.mLightFadeStart);
        mStableLightSets = settings.mStableLightSets;
        mSingleBuffered = settings.mSingleBuffered;
    }

    LightManager::LightManager(const LightManager& copy, const osg::CopyOp& copyop)
        : osg::Group(copy, copyop)
        , mResourceSystem(copy.mResourceSystem)
        , mLightingMask(copy.mLightingMask)
        , mSun(copy.mSun)
        , mClusteredLighting(copy.mClusteredLighting)
        , mPointLightRadiusMultiplier(copy.mPointLightRadiusMultiplier)
        , mPointLightFadeEnd(copy.mPointLightFadeEnd)
        , mPointLightFadeStart(copy.mPointLightFadeStart)
        , mMaxLights(copy.mMaxLights)
        , mSupportsClustered(copy.mSupportsClustered)
        , mPPLightBuffer(copy.mPPLightBuffer)
    {
        mStableLightSets = copy.mStableLightSets;
        mSingleBuffered = copy.mSingleBuffered;
    }

    bool LightManager::getClusteredLighting() const
    {
        return mClusteredLighting;
    }

    int LightManager::getMaxLights() const
    {
        return mMaxLights;
    }

    void LightManager::setMaxLights(int value)
    {
        mMaxLights = std::min(value, sLightsThatFit);
    }

    Shader::ShaderManager::DefineMap LightManager::getLightDefines() const
    {
        Shader::ShaderManager::DefineMap defines;

        defines["maxLights"] = std::to_string(getMaxLights());
        defines["lightingMethodClustered"] = mClusteredLighting ? "1" : "0";
        defines["useGPUShader4"] = std::to_string(mClusteredLighting);
        defines["simpleLighting"] = "0";

        return defines;
    }

    void LightManager::processChangedSettings(
        float lightRadiusMultiplier, float maximumLightDistance, float lightFadeStart)
    {
        updateSettings(lightRadiusMultiplier, maximumLightDistance, lightFadeStart);
    }

    void LightManager::updateMaxLights(int maxLights)
    {
        setMaxLights(maxLights);
        mLightListStateSetCache.clear(); // OT3-3558: the kept sets have room for the old number only

        getStateSet()->removeUniform("LightBuffer");
        getStateSet()->addUniform(generateLightBufferUniform());
    }

    void LightManager::updateSettings(float lightRadiusMultiplier, float maximumLightDistance, float lightFadeStart)
    {
        mPointLightRadiusMultiplier = lightRadiusMultiplier;
        mPointLightFadeEnd = maximumLightDistance;
        if (mPointLightFadeEnd > 0)
            mPointLightFadeStart = mPointLightFadeEnd * lightFadeStart;
        mCullCallback->reset();
    }

    void LightManager::enableClustered(bool enabled)
    {
        if (!enabled)
        {
            initPerObjectUniform(mMaxLights);
        }
        else
        {
            initClustered();
        }
    }

    void LightManager::initPerObjectUniform(int targetLights)
    {
        mClusteredLighting = false;
        setMaxLights(targetLights);

        getOrCreateStateSet()->addUniform(generateLightBufferUniform());

        mCullCallback->reset();
    }

    void LightManager::initClustered()
    {
        mClusteredLighting = true;
        mCullCallback->reset();
    }

    void LightManager::setLightingMask(size_t mask)
    {
        mLightingMask = mask;
    }

    size_t LightManager::getLightingMask() const
    {
        return mLightingMask;
    }

    void LightManager::update(size_t frameNum)
    {
        if (mPPLightBuffer)
            mPPLightBuffer->clear(frameNum);

        mLights.clear();
        mLampSum.begin({ mLampPoint.x(), mLampPoint.y(), mLampPoint.z() });
        mLightsInViewSpace.clear();
#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)
        if (frameNum % 4 == 0)
        {
            // Before the cache is cleared below: its size is the last frame's distinct StateSets.
            EM_ASM(
                {
                    var s = {};
                    s.lists = $0;
                    s.lit = $1;
                    s.overflow = $2;
                    s.changed = $3;
                    s.repicks = $4;
                    s.maxCand = $5;
                    s.maxLights = $6;
                    s.stateSets = $7;
                    s.frame = $8;
                    s.newSets = $9;
                    globalThis.__omwLightStats = s;
                },
                sWebLightStats.mLists, sWebLightStats.mLit, sWebLightStats.mOverflow, sWebLightStats.mChanged,
                sWebLightStats.mRepicks, static_cast<double>(sWebLightStats.mMaxCandidates),
                static_cast<double>(getMaxLights()), static_cast<double>(mLightListStateSetCache.size()),
                static_cast<double>(frameNum), static_cast<double>(mLightSetsNew));
            sWebLightStats.mMaxCandidates = 0;
            mLightSetsNew = 0;
        }
#endif
        mViewSlots.clear();
        if (mStableLightSets)
        {
            // OT3-1513 (SG1): entries are rewritten on their first use in a frame; drop only the ones
            // unused for 8 frames (a light list gone, a camera gone).
            for (auto it = mLightListStateSetCache.begin(); it != mLightListStateSetCache.end();)
            {
                if (frameNum > it->second.mLastUsed + 8)
                    it = mLightListStateSetCache.erase(it);
                else
                    ++it;
            }
            return;
        }
        // The cached StateSets hold this frame's light positions/colours in view space, so they
        // are only valid for the frame that built them.
        mLightListStateSetCache.clear();
    }

    int LightManager::viewSlot(const osg::Camera* camera, const osg::Matrix& view)
    {
        int slot = 0;
        for (const auto& [seenCamera, seenView] : mViewSlots)
        {
            if (seenCamera != camera)
                continue;
            if (sameView(seenView, view))
                return slot;
            ++slot;
        }
        mViewSlots.emplace_back(camera, view);
        return slot;
    }

    void LightManager::addLight(LightSource* lightSource, const osg::Matrixf& worldMat, size_t frameNum)
    {
        LightSourceTransform l;
        l.mLightSource = lightSource;
        l.mWorldMatrix = worldMat;
        osg::Vec3f pos = worldMat.getTrans();
        lightSource->getLight(frameNum)->setPosition(osg::Vec4f(pos, 1.f));

        mLights.push_back(l);
        mLampSum.add({ pos.x(), pos.y(), pos.z() }, lightSource->getLampStrength(),
            lightSource->getRadius() * mPointLightRadiusMultiplier);
    }

    void LightManager::setSunlight(osg::ref_ptr<osg::Light> sun)
    {
        mSun = sun;
    }

    osg::ref_ptr<osg::Light> LightManager::getSunlight()
    {
        return mSun;
    }

    osg::ref_ptr<osg::StateSet> LightManager::getLightListStateSet(
        const LightList& lightList, size_t frameNum, const osg::RefMatrix* viewMatrix, const osg::Camera* camera)
    {
        // Cache hit? The light list determines the contents entirely, so two objects lit by the
        // same lamps get the same StateSet object -- which also means osg::State sees the SAME
        // uniform pointer twice in a row and can skip the re-upload. Cleared each frame in
        // update(), so the per-frame values below stay correct.
        // OT3-1049: the uniform holds each light's position times THIS camera's view matrix, so the
        // key starts with the view (as raw bits). Keyed by the ids alone, a camera with another view
        // (the interior water reflection, the local map) got the main view's positions; refraction
        // shares the main view's matrix and still shares its StateSets.
        // OT3-1513 (SG1): with stable light sets, keyed by (camera, view slot, ids) and kept across frames; the
        // first use in a frame rewrites the same uniforms in place (setElement/set bump their modified counts,
        // so GL re-sends them and WebGPU's value tokens change). A second view of one camera in one frame gets
        // its own slot, so OT3-1049's guarantee holds.
        const bool stable = mStableLightSets && camera;
        std::vector<int> key = stable ? stableLightSetKey(camera, viewSlot(camera, *viewMatrix), lightList)
                                      : lightListStateSetKey(*viewMatrix, lightList);

        LightSetEntry& entry = mLightListStateSetCache[std::move(key)];
        entry.mLastUsed = frameNum;
        if (entry.mStateSet && entry.mBuiltFrame == frameNum)
            return entry.mStateSet;
        if (!entry.mStateSet)
        {
            entry.mStateSet = new osg::StateSet;
            entry.mData = generateLightBufferUniform();
            entry.mCount = new osg::Uniform("PointLightCount", static_cast<int>(lightList.size()));
            entry.mStateSet->addUniform(entry.mData);
            entry.mStateSet->addUniform(entry.mCount);
            ++mLightSetsNew;
        }

        for (size_t i = 0; i < lightList.size(); ++i)
        {
            auto* light = lightList[i]->mLightSource->getLight(frameNum);
            osg::Matrixf lightMat;
            configurePosition(lightMat, light->getPosition() * (*viewMatrix));
            configureAmbient(lightMat, light->getAmbient());
            configureDiffuse(lightMat, light->getDiffuse());
            configureSpecular(lightMat, light->getSpecular());
            configureAttenuation(lightMat, light->getConstantAttenuation(), light->getLinearAttenuation(),
                light->getQuadraticAttenuation(),
                lightList[i]->mLightSource->getRadius() * mPointLightRadiusMultiplier);

            entry.mData->setElement(static_cast<unsigned int>(i), lightMat);
        }
        entry.mCount->set(static_cast<int>(lightList.size()));
        entry.mBuiltFrame = frameNum;
        return entry.mStateSet;
    }

    const std::vector<LightManager::LightSourceViewBound>& LightManager::getLightsInViewSpace(
        osgUtil::CullVisitor* cv, const osg::RefMatrix* viewMatrix, size_t frameNum)
    {
        osg::Camera* camera = cv->getCurrentCamera();

        osg::observer_ptr<osg::Camera> camPtr(camera);
        auto it = mLightsInViewSpace.find(camPtr);

        if (it == mLightsInViewSpace.end())
        {
            it = mLightsInViewSpace.insert(std::make_pair(camPtr, LightSourceViewBoundCollection())).first;

            for (const auto& transform : mLights)
            {
                osg::Matrixf worldViewMat = transform.mWorldMatrix * (*viewMatrix);

                float radius = transform.mLightSource->getRadius() * mPointLightRadiusMultiplier;

                osg::BoundingSphere viewBound(osg::Vec3f(), radius);
                transformBoundingSphere(worldViewMat, viewBound);

                if (transform.mLightSource->getLastAppliedFrame() != frameNum && mPointLightFadeEnd != 0.f)
                {
                    const float fadeDelta = mPointLightFadeEnd - mPointLightFadeStart;
                    const float viewDelta = viewBound.center().length() - mPointLightFadeStart;
                    float fade = 1 - std::clamp(viewDelta / fadeDelta, 0.f, 1.f);
                    if (fade == 0.f)
                        continue;

                    auto* light = transform.mLightSource->getLight(frameNum);
                    light->setDiffuse(light->getDiffuse() * fade);
                    light->setSpecular(light->getSpecular() * fade);
                    light->setAmbient(transform.mLightSource->getOwnAmbient() * fade);
                    transform.mLightSource->setLastAppliedFrame(frameNum);
                }

                LightSourceViewBound l;
                l.mLightSource = transform.mLightSource;
                l.mViewBound = viewBound;
                it->second.push_back(l);
            }

            const bool fillPPBuffer = mPPLightBuffer && it->first->getName() == Constants::SceneCamera;

            if (mClusteredLighting || fillPPBuffer)
            {
                auto sorter = [](const LightManager::LightSourceViewBound& left,
                                  const LightManager::LightSourceViewBound& right) {
                    return left.mViewBound.center().length2() - left.mViewBound.radius2()
                        < right.mViewBound.center().length2() - right.mViewBound.radius2();
                };

                std::sort(it->second.begin(), it->second.end(), sorter);

                osg::CullingSet& cullingSet = cv->getModelViewCullingStack().front();
                for (auto& bound : it->second)
                {
                    const auto* light = bound.mLightSource->getLight(frameNum);
                    const float radius = bound.mLightSource->getRadius() * mPointLightRadiusMultiplier;
                    osg::BoundingSphere frustumBound = bound.mViewBound;
                    frustumBound.radius() = radius * 2.f;

                    bound.mCulled = cullingSet.isCulled(frustumBound);

                    // (a light that darkens has a diffuse or, OT3-1249, an ambient below zero)
                    if (bound.mCulled || bound.mLightSource->getEmpty() || light->getDiffuse().x() < 0.f
                        || light->getAmbient().x() < 0.f)
                        continue;

                    if (fillPPBuffer)
                        getPPLightsBuffer()->setLight(frameNum, light, radius);
                }
            }
        }

        return it->second;
    }

    osg::ref_ptr<osg::Uniform> LightManager::generateLightBufferUniform()
    {
        osg::ref_ptr<osg::Uniform> uniform = new osg::Uniform(osg::Uniform::FLOAT_MAT4, "LightBuffer", getMaxLights());

        return uniform;
    }

    void LightManager::setCollectPPLights(bool enabled)
    {
        if (enabled)
            mPPLightBuffer = std::make_shared<PPLightBuffer>();
        else
            mPPLightBuffer = nullptr;
    }

    LightSource::LightSource()
        : mRadius(0.f)
        , mActorFade(1.f)
        , mLastAppliedFrame(0)
    {
        setUpdateCallback(new CollectLightCallback);
        mId = sLightId++;
    }

    LightSource::LightSource(const LightSource& copy, const osg::CopyOp& copyop)
        : osg::Node(copy, copyop)
        , mRadius(copy.mRadius)
        , mActorFade(copy.mActorFade)
        , mOwnAmbient(copy.mOwnAmbient)
        , mLampStrength(copy.mLampStrength)
        , mLastAppliedFrame(copy.mLastAppliedFrame)
    {
        mId = sLightId++;

        for (size_t i = 0; i < mLight.size(); ++i)
            mLight[i] = new osg::Light(*copy.mLight[i].get(), copyop);
    }

    void LightListCallback::operator()(osg::Node* node, osgUtil::CullVisitor* cv)
    {
        bool pushedState = pushLightState(node, cv);
        traverse(node, cv);
        if (pushedState)
            cv->popStateSet();
    }

    bool LightListCallback::pushLightState(osg::Node* node, osgUtil::CullVisitor* cv)
    {
        if (!mLightManager)
        {
            mLightManager = findLightManager(cv->getNodePath());
            if (!mLightManager)
                return false;
        }

        // This cull callback SHOULD REALLY NOT EXIST when clustered shading is active!
        if (mLightManager->getClusteredLighting())
            return false;

        if (!(cv->getTraversalMask() & mLightManager->getLightingMask()))
            return false;

        // Possible optimizations:
        // - organize lights in a quad tree

        // Don't use Camera::getViewMatrix, that one might be relative to another camera!
        const osg::RefMatrix* viewMatrix = cv->getCurrentRenderStage()->getInitialViewMatrix();

        // Update the light list once per frame and view. Upstream computed it once per frame, from the
        // first camera that culled the node, and every later camera reused it (OT3-1049): a camera
        // with another view (the interior water reflection, the local map) then picked lights by
        // the main view's bounds. Refraction shares the main view and still reuses the list.
        const bool newFrame = mLastFrameNumber != cv->getTraversalNumber();
        if (newFrame || !mHasView || !sameView(mLastView, *viewMatrix))
        {
            mLastFrameNumber = cv->getTraversalNumber();
            mLastView = *viewMatrix;
            mHasView = true;

            // Get the node bounds in view space
            // NB: do not node->getBound() * modelView, that would apply the node's transformation twice
            osg::BoundingSphere nodeBound;
            const osg::Transform* transform = node->asTransform();
            if (transform)
            {
                for (unsigned int i = 0; i < transform->getNumChildren(); ++i)
                    nodeBound.expandBy(transform->getChild(i)->getBound());
            }
            else
                nodeBound = node->getBound();

            transformBoundingSphere(*cv->getModelViewMatrix(), nodeBound);

            const std::vector<LightManager::LightSourceViewBound>& lights
                = mLightManager->getLightsInViewSpace(cv, viewMatrix, mLastFrameNumber);

            LightManager::LightList candidates;
            for (const LightManager::LightSourceViewBound& light : lights)
            {
                if (mIgnoredLightSources.contains(light.mLightSource))
                    continue;

                if (light.mViewBound.intersects(nodeBound))
                    candidates.push_back(&light);
            }

            // OT3-1071: the stable cut (lightcut.hpp). Keyed by the gap to the nearest point of the
            // bound, not the distance to its centre (a terrain or paging chunk's centre jumps when
            // the quadtree splits it, and the winners flipped: the lamp pool that comes and goes),
            // with last frame's lights held against near-equal newcomers. Ordered by id, so one set
            // of lights is one cached StateSet.
            const size_t maxLights = mLightManager->getMaxLights();
            mCutLights.clear();
            mCutLights.reserve(candidates.size());
            for (const auto* light : candidates)
            {
                const osg::Vec3f& c = light->mViewBound.center();
                mCutLights.push_back(
                    { c.x(), c.y(), c.z(), light->mViewBound.radius(), light->mLightSource->getId() });
            }
            const LightCut::Bound bound{ nodeBound.center().x(), nodeBound.center().y(), nodeBound.center().z(),
                nodeBound.radius() };
            LightCut::select(bound, mCutLights, maxLights, mHeldIds, mCutWinners);

            mLightList.clear();
            for (std::size_t index : mCutWinners)
                mLightList.push_back(candidates[index]);

#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)
            sWebLightStats.mLists += 1;
            if (!mLightList.empty())
                sWebLightStats.mLit += 1;
            sWebLightStats.mMaxCandidates
                = std::max(sWebLightStats.mMaxCandidates, static_cast<unsigned>(candidates.size()));
            if (!newFrame)
                sWebLightStats.mRepicks += 1;
            if (candidates.size() > maxLights)
            {
                sWebLightStats.mOverflow += 1;
                bool same = newFrame && mHeldIds.size() == mCutWinners.size();
                for (std::size_t i = 0; same && i < mCutWinners.size(); ++i)
                    same = mHeldIds[i] == mCutLights[mCutWinners[i]].id;
                if (newFrame && !mHeldIds.empty() && !same)
                    sWebLightStats.mChanged += 1;
            }
#endif

            // Hold the main (first) view's lights for the next frame; another view in the same frame
            // picks its own list against them but does not replace them.
            if (newFrame)
            {
                mHeldIds.clear();
                for (std::size_t index : mCutWinners)
                    mHeldIds.push_back(mCutLights[index].id); // ascending: select() orders by id
            }
        }

        if (!mLightList.empty())
        {
            cv->pushStateSet(
                mLightManager->getLightListStateSet(mLightList, mLastFrameNumber, viewMatrix, cv->getCurrentCamera()));
            return true;
        }
        return false;
    }
}
