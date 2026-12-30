#ifndef OPENMW_COMPONENTS_SCENEUTIL_LIGHTMANAGER_H
#define OPENMW_COMPONENTS_SCENEUTIL_LIGHTMANAGER_H

#include <array>
#include <memory>
#include <set>
#include <unordered_map>

#include <osg/BufferIndexBinding>
#include <osg/BufferTemplate>
#include <osg/DispatchCompute>
#include <osg/Group>
#include <osg/Light>
#include <osg/NodeVisitor>
#include <osg/observer_ptr>

#include <components/misc/constants.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/sceneutil/clusteredlighting.hpp>
#include <components/sceneutil/lampaim.hpp>
#include <components/sceneutil/lightcut.hpp>
#include <components/sceneutil/nodecallback.hpp>

namespace SceneUtil
{
    template <class T>
    using DoubleBuffer = std::array<T, 2>;

    class PPLightBuffer
    {
    public:
        inline static constexpr auto sMaxPPLights = 40;
        inline static constexpr auto sMaxPPLightsArraySize = sMaxPPLights * 3;

        PPLightBuffer()
        {
            for (size_t i = 0; i < 2; ++i)
            {
                mIndex[i] = 0;
                mUniformBuffers[i]
                    = new osg::Uniform(osg::Uniform::FLOAT_VEC4, "omw_PointLights", sMaxPPLightsArraySize);
                mUniformCount[i] = new osg::Uniform("omw_PointLightsCount", static_cast<int>(0));
            }
        }

        void applyUniforms(size_t frame, osg::StateSet* stateset)
        {
            size_t frameId = frame % 2;

            if (!stateset->getUniform("omw_PointLights"))
                stateset->addUniform(mUniformBuffers[frameId]);
            if (!stateset->getUniform("omw_PointLightsCount"))
                stateset->addUniform(mUniformCount[frameId]);

            mUniformBuffers[frameId]->dirty();
            mUniformCount[frameId]->dirty();
        }

        void clear(size_t frame) { mIndex[frame % 2] = 0; }

        void setLight(size_t frame, const osg::Light* light, float radius)
        {
            size_t frameId = frame % 2;
            int i = mIndex[frameId];

            if (i >= (sMaxPPLights - 1))
                return;

            i *= 3;

            mUniformBuffers[frameId]->setElement(i + 0, light->getPosition());
            mUniformBuffers[frameId]->setElement(i + 1, light->getDiffuse());
            mUniformBuffers[frameId]->setElement(i + 2,
                osg::Vec4f(light->getConstantAttenuation(), light->getLinearAttenuation(),
                    light->getQuadraticAttenuation(), radius));

            mIndex[frameId]++;
        }

        void updateCount(size_t frame)
        {
            size_t frameId = frame % 2;
            mUniformCount[frameId]->set(mIndex[frameId]);
        }

    private:
        DoubleBuffer<int> mIndex;
        DoubleBuffer<osg::ref_ptr<osg::Uniform>> mUniformBuffers;
        DoubleBuffer<osg::ref_ptr<osg::Uniform>> mUniformCount;
    };

    /// LightSource managed by a LightManager.
    /// @par Typically used for point lights. Spot lights are not supported yet. Directional lights affect the whole
    /// scene
    ///     so do not need to be managed by a LightManager - so for directional lights use a plain osg::LightSource
    ///     instead.
    /// @note LightSources must be decorated by a LightManager node in order to have an effect. Typical use would
    ///     be one LightManager as the root of the scene graph.
    /// @note One needs to attach LightListCallback's to the scene to have objects receive lighting from LightSources.
    ///     See the documentation of LightListCallback for more information.
    /// @note The position of the contained osg::Light is automatically updated based on the LightSource's world
    /// position.
    class LightSource : public osg::Node
    {
        // double buffered osg::Light's, since one of them may be in use by the draw thread at any given time
        DoubleBuffer<osg::ref_ptr<osg::Light>> mLight;

        // LightSource will affect objects within this radius
        float mRadius;

        int mId;

        float mActorFade;

        osg::Vec4f mOwnAmbient;

        float mLampStrength = 0.f;

        size_t mLastAppliedFrame;

        bool mEmpty = false;

    public:
        META_Node(SceneUtil, LightSource)

        LightSource();

        LightSource(const LightSource& copy, const osg::CopyOp& copyop);

        float getRadius() const { return mRadius; }

        // OT3-1178: how much this light counts for where an interior's shadows fall (lampaim.hpp); 0 = not at all.
        // Set once, so a flame's flicker does not move a shadow.
        void setLampStrength(float strength) { mLampStrength = strength; }
        float getLampStrength() const { return mLampStrength; }

        /// The LightSource will affect objects within this radius.
        void setRadius(float radius) { mRadius = radius; }

        void setActorFade(float alpha) { mActorFade = alpha; }

        float getActorFade() const { return mActorFade; }

        void setEmpty(bool empty) { mEmpty = empty; }

        bool getEmpty() const { return mEmpty; }

        /// Get the osg::Light safe for modification in the given frame.
        /// @par May be used externally to animate the light's color/attenuation properties,
        /// and is used internally to synchronize the light's position with the position of the LightSource.
        osg::Light* getLight(size_t frame) { return mLight[frame % 2]; }

        /// @warning It is recommended not to replace an existing osg::Light, because there might still be
        /// references to it in the light StateSet cache that are associated with this LightSource's ID.
        /// These references will stay valid due to ref_ptr but will point to the old object.
        /// @warning Do not modify the \a light after you've called this function.
        void setLight(osg::Light* light)
        {
            mLight[0] = light;
            mLight[1] = new osg::Light(*light);
            mOwnAmbient = light->getAmbient();
        }

        // OT3-2059: the ambient setLight was given. The distance fade scales this one: no controller writes a light's
        // ambient again each frame, as LightController does the diffuse.
        const osg::Vec4f& getOwnAmbient() const { return mOwnAmbient; }

        /// Get the unique ID for this light source.
        int getId() const { return mId; }

        void setLastAppliedFrame(size_t lastAppliedFrame) { mLastAppliedFrame = lastAppliedFrame; }

        size_t getLastAppliedFrame() const { return mLastAppliedFrame; }
    };

    struct LightSettings
    {
        bool mClusteredLighting = false;
        int mMaxLights = 8;
        float mMaximumLightDistance = Constants::CellSizeInUnits;
        float mLightFadeStart = 0;
        float mLightRadiusMultiplier = 1;
        osg::Vec3i mClusteredGridSize = { 16, 8, 24 };
        int mClusteredWorkGroupSize = 512;
        // OT3-1513 (SG1): keep the light-list StateSets across frames ([Shaders] web stable light sets).
        // Off here so the editor and the unit tests keep the per-frame cache; the game passes the setting.
        bool mStableLightSets = false;
        // OT3-2413 (finding 1320): one StateSet for the sun, above the whole scene, instead of two that take turns
        // ([Shaders] web stable scene state). Only without a draw thread; per-object lighting only.
        bool mSingleBuffered = false;
    };

    class LightManagerCullCallback;

    /// @brief Decorator node implementing the rendering of any number of LightSources that can be anywhere in the
    /// subgraph.
    class LightManager : public osg::Group
    {
    public:
        struct LightSourceTransform
        {
            LightSource* mLightSource;
            osg::Matrixf mWorldMatrix;
        };

        struct LightSourceViewBound
        {
            LightSource* mLightSource;
            osg::BoundingSphere mViewBound;
            bool mCulled = false;
        };

        using LightList = std::vector<const LightSourceViewBound*>;
        using SupportedMethods = std::array<bool, 3>;

        META_Node(SceneUtil, LightManager)

        explicit LightManager(
            const LightSettings& settings = LightSettings{}, Resource::ResourceSystem* resourceSystem = nullptr);

        LightManager(const LightManager& copy, const osg::CopyOp& copyop);

        /// @param mask This mask is compared with the current Camera's cull mask to determine if lighting is desired.
        /// By default, it's ~0u i.e. always on.
        /// If you have some views that do not require lighting, then set the Camera's cull mask to not include
        /// the lightingMask for a much faster cull and rendering.
        void setLightingMask(size_t mask);
        size_t getLightingMask() const;

        /// Internal use only, called automatically by the LightManager's UpdateCallback
        void update(size_t frameNum);

        /// Internal use only, called automatically by the LightSource's UpdateCallback
        void addLight(LightSource* lightSource, const osg::Matrixf& worldMat, size_t frameNum);

        const std::vector<LightSourceViewBound>& getLightsInViewSpace(
            osgUtil::CullVisitor* cv, const osg::RefMatrix* viewMatrix, size_t frameNum);

        osg::ref_ptr<osg::StateSet> getLightListStateSet(const LightList& lightList, size_t frameNum,
            const osg::RefMatrix* viewMatrix, const osg::Camera* camera = nullptr);

        // OT3-1178: the lamps as seen from a point, summed while the update traversal hands them over (each light is
        // alive then). Read it before the next traversal, and set the point for that one.
        const LampAim::Sum& getLampSum() const { return mLampSum; }
        void setLampPoint(const osg::Vec3f& at) { mLampPoint = at; }

        void setSunlight(osg::ref_ptr<osg::Light> sun);
        osg::ref_ptr<osg::Light> getSunlight();

        bool getClusteredLighting() const;

        bool isSingleBuffered() const { return mSingleBuffered; } // OT3-2413

        int getMaxLights() const;

        /// The most lights a shader of this machine can hold (finding 1679); a higher setting works as this many.
        static void setLightsThatFit(int value) { sLightsThatFit = value; }

        bool isClusteredSupported() { return mSupportsClustered; }

        std::map<std::string, std::string> getLightDefines() const;

        void processChangedSettings(float lightBoundsMultiplier, float maximumLightDistance, float lightFadeStart);

        /// Not thread safe, it is the responsibility of the caller to stop/start threading on the viewer
        void updateMaxLights(int maxLights);

        osg::ref_ptr<osg::Uniform> generateLightBufferUniform();

        // Whether to collect main scene camera points lights into a buffer to be later sent to postprocessing shaders
        void setCollectPPLights(bool enabled);

        std::shared_ptr<PPLightBuffer> getPPLightsBuffer() { return mPPLightBuffer; }

        float getPointLightRadiusMultiplier() const { return mPointLightRadiusMultiplier; }

        float getPointLightFadeEnd() const { return mPointLightFadeEnd; }

        void enableClustered(bool enabled);

        Resource::ResourceSystem* getResourceSystem() { return mResourceSystem; }

    private:
        void initPerObjectUniform(int targetLights);
        void initClustered();

        void updateSettings(float lightBoundsMultiplier, float maximumLightDistance, float lightFadeStart);

        void setMaxLights(int value);

        // OT3-1513: the index of `view` among the views `camera` was culled with this frame (0 for the first).
        int viewSlot(const osg::Camera* camera, const osg::Matrix& view);

        Resource::ResourceSystem* mResourceSystem;

        std::vector<LightSourceTransform> mLights;

        LampAim::Sum mLampSum;
        osg::Vec3f mLampPoint;

        using LightSourceViewBoundCollection = std::vector<LightSourceViewBound>;
        std::map<osg::observer_ptr<osg::Camera>, LightSourceViewBoundCollection> mLightsInViewSpace;

        // Per-frame cache of the StateSet built for a given light list (F2). Without it,
        // getLightListStateSet() allocated a fresh StateSet AND a fresh maxLights-sized
        // FLOAT_MAT4 uniform for every lit object, on every cull, for every camera pass -- and
        // because each was a NEW uniform pointer, osg::State's per-location upload dedup could
        // never skip the 1KB re-upload either. Objects in one room overwhelmingly share a light
        // list, so a hit here removes both costs at once. Keyed on the light-source ids, which
        // are what actually determine the contents. Cleared every frame in update().
        // OT3-1513 (SG1): with mStableLightSets the key is (camera, view slot, light ids) instead and an entry
        // lives across frames: its first use in a frame rewrites the uniforms in place (mBuiltFrame), so the
        // StateSet's address, and the cull's StateGraph subtree under it, stay put. Dropped after 8 unused frames.
        struct LightSetEntry
        {
            osg::ref_ptr<osg::StateSet> mStateSet;
            osg::ref_ptr<osg::Uniform> mData, mCount;
            size_t mBuiltFrame = ~size_t(0);
            size_t mLastUsed = 0;
        };
        std::map<std::vector<int>, LightSetEntry> mLightListStateSetCache;
        bool mStableLightSets = false;
        bool mSingleBuffered = false; // OT3-2413
        // OT3-1513: this frame's (camera, view) pairs in cull order, for viewSlot(). Cleared in update().
        std::vector<std::pair<const osg::Camera*, osg::Matrix>> mViewSlots;
        size_t mLightSetsNew = 0; // StateSets allocated since the last __omwLightStats publish

        size_t mLightingMask;

        osg::ref_ptr<osg::Light> mSun;

        bool mClusteredLighting;

        float mPointLightRadiusMultiplier;
        float mPointLightFadeEnd;
        float mPointLightFadeStart;

        int mMaxLights;
        static inline int sLightsThatFit = 64;

        bool mSupportsClustered;

        std::shared_ptr<PPLightBuffer> mPPLightBuffer;

        osg::ref_ptr<LightManagerCullCallback> mCullCallback;
    };

    class LightManagerCullCallback
        : public SceneUtil::NodeCallback<LightManagerCullCallback, LightManager*, osgUtil::CullVisitor*>
    {
    public:
        LightManagerCullCallback(const LightSettings& settings = LightSettings{});

        void operator()(LightManager* node, osgUtil::CullVisitor* cv);

        void reset() { mCache.clear(); }

        struct ViewData
        {
            DoubleBuffer<osg::Matrixd> mProjection;
            DoubleBuffer<osg::ref_ptr<osg::BufferTemplate<std::vector<PointLight>>>> mGPULights;
            DoubleBuffer<osg::ref_ptr<osg::StateSet>> mStateSet;
            DoubleBuffer<osg::ref_ptr<osg::ShaderStorageBufferBinding>> mPointLightSSBB;
            DoubleBuffer<osg::ref_ptr<osg::ShaderStorageBufferBinding>> mLightGridSSBB;
            DoubleBuffer<osg::ref_ptr<osg::ShaderStorageBufferBinding>> mLightIndexListSSBB;
            DoubleBuffer<osg::ref_ptr<osg::ShaderStorageBufferBinding>> mLightIndexCounterSSBB;
            DoubleBuffer<osg::ref_ptr<osg::DispatchCompute>> mClusterComputeNode;
            DoubleBuffer<osg::ref_ptr<osg::DispatchCompute>> mCullComputeNode;
            osg::ref_ptr<osg::ShaderStorageBufferBinding> mClusterSSBB;

            float clusterFar = 1.f;
            size_t mLastFrameNumber = 0;
        };

        std::unordered_map<osg::Camera*, ViewData> mCache;

        const int mGridSizeX;
        const int mGridSizeY;
        const int mGridSizeZ;
        const int mNumClusters;
        const int mWorkGroupSize;

        const int mMaxLightsPerCluster = 512;
    };

    /// To receive lighting, objects must be decorated by a LightListCallback. Light list callbacks must be added via
    /// node->addCullCallback(new LightListCallback). Once a light list callback is added to a node, that node and all
    /// its child nodes can receive lighting.
    /// @par The placement of these LightListCallbacks affects the granularity of light lists. Having too fine grained
    /// light lists can result in degraded performance. Too coarse grained light lists can result in lights no longer
    /// rendering when the size of a light list exceeds the OpenGL limit on the number of concurrent lights (8). A good
    /// starting point is to attach a LightListCallback to each game object's base node.
    /// @note Not thread safe for CullThreadPerCamera threading mode.
    /// @note Due to lack of OSG support, the callback does not work on Drawables.
    class LightListCallback : public SceneUtil::NodeCallback<LightListCallback, osg::Node*, osgUtil::CullVisitor*>
    {
    public:
        LightListCallback()
            : mLightManager(nullptr)
            , mLastFrameNumber(0)
        {
        }
        LightListCallback(const LightListCallback& copy, const osg::CopyOp& copyop)
            : osg::Object(copy, copyop)
            , SceneUtil::NodeCallback<LightListCallback, osg::Node*, osgUtil::CullVisitor*>(copy, copyop)
            , mLightManager(copy.mLightManager)
            , mLastFrameNumber(0)
            , mIgnoredLightSources(copy.mIgnoredLightSources)
        {
        }

        META_Object(SceneUtil, LightListCallback)

        void operator()(osg::Node* node, osgUtil::CullVisitor* nv);

        bool pushLightState(osg::Node* node, osgUtil::CullVisitor* nv);

        std::set<SceneUtil::LightSource*>& getIgnoredLightSources() { return mIgnoredLightSources; }

    private:
        LightManager* mLightManager;
        size_t mLastFrameNumber;
        LightManager::LightList mLightList;
        std::set<SceneUtil::LightSource*> mIgnoredLightSources;
        // OT3-1049: the view mLightList was picked for (another view in the same frame re-picks it).
        osg::Matrix mLastView;
        bool mHasView = false;
        // OT3-1071: the ids of the lights the first view used last frame, ascending (the cut holds
        // them against near-equal newcomers), and scratch for the cut.
        std::vector<int> mHeldIds;
        std::vector<LightCut::Light> mCutLights;
        std::vector<std::size_t> mCutWinners;
    };

    void configureStateSetSunOverride(const osg::Light* light, osg::StateSet* stateset,
        int mode = osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);

    void configureSunAmbientOverride(const osg::Vec4f& ambient, osg::StateSet* stateset);

    /// OT3-2749: a spell effect is never drawn brighter than its texture, as in the original. The web build does that for
    /// particles by itself (OT3-1188); this does it for the flat shapes of the same effects. Same switch.
    void capEffectLight(osg::StateSet* stateset);

    /// OT3-1213, OT3-1262: [Shaders] web flame glow where a display curve runs: flames and spell effects are drawn brighter than
    /// white. Set once, before the first model is loaded.
    void setFlameGlow(bool on);
    /// The number a flame's particles carry (WebClamps::flameGlow). Nothing while it is off.
    void glowFlame(osg::StateSet* stateset, bool added, float size);

    /// OT3-2871: [Shaders] web people cap: the lamps' light on a person or creature rolls off below 1 indoors too, so a held
    /// torch does not burn out its holder. For the node an actor stands on in the world (not a preview's); one uniform is
    /// shared by all. Nothing with the setting off, not even an empty state set: bodies share branches of the draw graph.
    void capActorLight(osg::Node& body);

    /// The scene root's webDayCap changed: gives the actors theirs (WebClamps::actorCapLevel).
    void setActorLightCap(float sceneLevel);
}

#endif
