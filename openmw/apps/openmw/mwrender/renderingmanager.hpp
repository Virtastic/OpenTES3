// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWRENDER_RENDERINGMANAGER_H
#define OPENMW_MWRENDER_RENDERINGMANAGER_H

#include "webfog.hpp"
#include "objects.hpp"
#include "renderinginterface.hpp"
#include "rendermode.hpp"
#include "waterlook.hpp"

#include "../mwmp/gridloadcells.hpp"

#include <components/esm/refid.hpp>
#include <components/sceneutil/lampaim.hpp>
#include <components/settings/settings.hpp>
#include <components/vfs/pathutil.hpp>

#include <osg/Light>
#include <osg/ref_ptr>

#include <osgUtil/IncrementalCompileOperation>

#include <deque>
#include <memory>
#include <span>
#include <unordered_map>

namespace osg
{
    class Group;
    class PositionAttitudeTransform;
}

namespace osgUtil
{
    class IntersectionVisitor;
    class Intersector;
}

namespace Resource
{
    class ResourceSystem;
    class GeneratedMaps;
}

namespace osgViewer
{
    class Viewer;
}

namespace ESM
{
    struct Cell;
    struct FormId;
    using RefNum = FormId;
}

namespace Terrain
{
    class World;
}

namespace Fallback
{
    class Map;
}

namespace SceneUtil
{
    class ShadowManager;
    class WorkQueue;
    class LightManager;
    class UnrefQueue;
    class PerViewUniformStateUpdater;
    class SharedUniformStateUpdater;
    class StateUpdater;
}

namespace DetourNavigator
{
    struct Navigator;
    struct Settings;
    struct AgentBounds;
}

namespace MWWorld
{
    class GroundcoverStore;
    class Cell;
}

namespace Debug
{
    struct DebugDrawer;
}

namespace MWRender
{
    class IntersectionVisitorWithIgnoreList;

    class EffectManager;
    class ScreenshotManager;
    class FogManager;
    class SkyManager;
    class NpcAnimation;
    class OwnShadow;
    class Pathgrid;
    class Camera;
    class RainCover;
    class Water;
    class TerrainStorage;
    class LandManager;
    class NavMesh;
    class ActorsPaths;
    class RecastMesh;
    class ObjectPaging;
    class Groundcover;
    class PostProcessor;

    class RenderingManager : public MWRender::RenderingInterface
    {
    public:
        RenderingManager(osgViewer::Viewer* viewer, osg::ref_ptr<osg::Group> rootNode,
            Resource::ResourceSystem* resourceSystem, SceneUtil::WorkQueue* workQueue,
            DetourNavigator::Navigator& navigator, const MWWorld::GroundcoverStore& groundcoverStore,
            SceneUtil::UnrefQueue& unrefQueue);
        ~RenderingManager();

        osgUtil::IncrementalCompileOperation* getIncrementalCompileOperation();

        MWRender::Objects& getObjects() override;

        Resource::ResourceSystem* getResourceSystem();

        SceneUtil::WorkQueue* getWorkQueue();
        Terrain::World* getTerrain();

        void preloadCommonAssets();

        double getReferenceTime() const;

        SceneUtil::LightManager* getLightRoot();

        void setNightEyeFactor(float factor);

        void setAmbientColour(const osg::Vec4f& colour);

        int skyGetMasserPhase() const;
        int skyGetSecundaPhase() const;
        void skySetMoonColour(bool red);

        const osg::Vec4f& getSunLightPosition() const { return mSunLight->getPosition(); }
        /// \param lowNight OT3-3778: 0, or up to 1 at night: the light, not the disc, stands as high as the original's (NightLight::unseenHeight).
        void setSunDirection(const osg::Vec3f& direction, float lowNight = 0.f);
        void setSunColour(const osg::Vec4f& diffuse, const osg::Vec4f& specular, float sunVis);
        void setWaterDaylight(float share) { mWaterDaylight = share; } ///< Finding 2076: 0 by night, 1 by day
        // OT3-1187: the weather's interpolated Glare_View, for the sunless-weather shadow skip
        void setSunDirectness(float directness);
        /// OT3-1209: [Shaders] web sky curve: the weather's sky colour and the glow of the sun (skycurve.hpp). After
        /// setSunColour and setMoonLight, every frame outdoors.
        void setSkyCurve(const osg::Vec4f& sky, float glareView, float daylight);
        /// OT3-3619: what open ground gets of the sun's colour from the sky at this hour (NightLight::skyOfHour with [Shaders] web low
        /// sky, else sSkyShare). Before setMoonLight and setSunDirectness, which turn the light down by it; rooms ask neither.
        void setSkyShare(float sky) { mSkyShare = sky; }
        /// OT3-1142: after setSunDirection and setSunColour, at night: the light stands at `toMoon` (unit length), and
        /// `directness` (0..1) of its light is a beam, as setSunDirectness is told next; highlights and the sea's glint are as strong
        /// as `shine`, which is the same number or more (OT3-3617); `glare` is the weather's share of direct
        /// light. Open ground is never darker than under the unseen sun (NightLight::keepGround). The sky and the effects keep the unseen sun.
        void setMoonLight(const osg::Vec3f& toMoon, const osg::Vec3f& besidePath, float directness, float shine, float glare);
        void setNight(bool isNight);

        void configureAmbient(const MWWorld::Cell& cell);
        void configureFog(const MWWorld::Cell& cell);
        void configureAerialHaze(float fogDepthRatio, float height); // OT3-1186
        void setOriginalFog(float weatherShare, float depth); // OT3-3696, before configureFog
        void configureFog(
            float fogDepth, float underwaterFog, float dlFactor, float dlOffset, const osg::Vec4f& colour, float hazeHeight);
#ifdef __EMSCRIPTEN__
        // OT3-1269: the scene root's webDayCap uniform (0 interiors, WebClamps::dayCapLevel outdoors).
        void setWebDayCap(float level);
        // OT3-2884: how much shape the ambient light has: 0 in rooms, [Shaders] web shade shape under the weather.
        void setShadeShape(float strength);
#endif

        void addCell(const MWWorld::CellStore* store);
        void removeCell(const MWWorld::CellStore* store);

        void enableTerrain(bool enable, ESM::RefId worldspace);

        void updatePtr(const MWWorld::Ptr& old, const MWWorld::Ptr& updated);

        void rotateObject(const MWWorld::Ptr& ptr, const osg::Quat& rot);
        void moveObject(const MWWorld::Ptr& ptr, const osg::Vec3f& pos);
        void scaleObject(const MWWorld::Ptr& ptr, const osg::Vec3f& scale);

        void removeObject(const MWWorld::Ptr& ptr);

        void setWaterEnabled(bool enabled);
        void setWaterHeight(float level);

        /// Take a screenshot of w*h onto the given image, not including the GUI.
        void screenshot(osg::Image* image, int w, int h);

        struct RayResult
        {
            bool mHit;
            osg::Vec3f mHitNormalWorld;
            osg::Vec3f mHitPointWorld;
            MWWorld::Ptr mHitObject;
            ESM::RefNum mHitRefnum;
            float mRatio;
        };

        RayResult castRay(const osg::Vec3f& origin, const osg::Vec3f& dest, bool ignorePlayer,
            bool ignoreActors = false, bool ignoreTerrain = false, std::span<const MWWorld::Ptr> ignoreList = {});

        /// Return the object under the mouse cursor / crosshair position, given by nX and nY normalized screen
        /// coordinates, where (0,0) is the top left corner.
        RayResult castCameraToViewportRay(const float nX, const float nY, float maxDistance, bool ignorePlayer,
            bool ignoreActors = false, bool ignoreTerrain = false);

        /// Get normalized screen coordinates of the bounding box's summit, where (0,0) is the top left corner
        osg::Vec2f getScreenCoords(const osg::BoundingBox& bb);

        void setSkyEnabled(bool enabled);

        bool toggleRenderMode(RenderMode mode);

        SkyManager* getSkyManager();

        void spawnEffect(VFS::Path::NormalizedView model, std::string_view texture, const osg::Vec3f& worldPosition,
            float scale = 1.f, bool isMagicVFX = true, bool useAmbientLight = true, std::string_view effectId = {},
            bool loop = false);

        void removeEffect(std::string_view effectId);

        /// Clear all savegame-specific data
        void clear();

        /// Clear all worldspace-specific data
        void notifyWorldSpaceChanged();

        void update(float dt, bool paused);

        Animation* getAnimation(const MWWorld::Ptr& ptr);
        const Animation* getAnimation(const MWWorld::ConstPtr& ptr) const;

        PostProcessor* getPostProcessor();

        void addWaterRippleEmitter(const MWWorld::Ptr& ptr);
        void removeWaterRippleEmitter(const MWWorld::Ptr& ptr);
        void addWaterfall(const MWWorld::Ptr& ptr, std::string_view model); // OT3-1257: only if it is one
        void emitWaterRipple(const osg::Vec3f& pos);
        void boltMoved(const osg::Vec3f& before, const osg::Vec3f& after); // OT3-1207

        void updatePlayerPtr(const MWWorld::Ptr& ptr);

        void removePlayer(const MWWorld::Ptr& player);
        void setupPlayer(const MWWorld::Ptr& player);
        void renderPlayer(const MWWorld::Ptr& player);

        void rebuildPtr(const MWWorld::Ptr& ptr);

        void processChangedSettings(const Settings::CategorySettingVector& settings);

        float getNearClipDistance() const { return mNearClip; }
        float getViewDistance() const { return mViewDistance; }

        // OT3-1047: `glide` eases the land fog to the new distance (WebFog::ViewGlide); the culling
        // distance steps at once either way. Without it the fog follows at once too.
        void setViewDistance(float distance, bool delay = false, bool glide = false);

        /// How far the terrain and object paging read at a viewing distance: further, for the corners
        /// of the view (the fog is not radial).
        float getTerrainViewDistance(float viewDistance) const;
        /// Finding 661: what the distant terrain of a worldspace reads at a viewing distance
        /// (Scene::prefetchGridArea names it to the page).
        MWMP::TerrainReach getTerrainReach(ESM::RefId worldspace, float viewDistance) const;

        float getTerrainHeightAt(const osg::Vec3f& pos, ESM::RefId worldspace);

        // camera stuff
        Camera* getCamera() { return mCamera.get(); }

        /// temporarily override the field of view with given value.
        void overrideFieldOfView(float val);
        void setFieldOfView(float val);
        float getFieldOfView() const;
        /// reset a previous overrideFieldOfView() call, i.e. revert to field of view specified in the settings file.
        void resetFieldOfView();

        osg::Vec3f getHalfExtents(const MWWorld::ConstPtr& object) const;

        // Return local bounding box. Safe to be called in parallel with cull thread.
        osg::BoundingBox getCullSafeBoundingBox(const MWWorld::Ptr& ptr) const;

        void exportSceneGraph(
            const MWWorld::Ptr& ptr, const std::filesystem::path& filename, const std::string& format);

        Debug::DebugDrawer& getDebugDrawer() const { return *mDebugDraw; }

        LandManager* getLandManager() const;

        bool toggleBorders();

        void updateActorPath(const MWWorld::ConstPtr& actor, const std::deque<osg::Vec3f>& path,
            const DetourNavigator::AgentBounds& agentBounds, const osg::Vec3f& start, const osg::Vec3f& end) const;

        void removeActorPath(const MWWorld::ConstPtr& actor) const;

        void setNavMeshNumber(const std::size_t value);

        void setActiveGrid(const osg::Vec4i& grid);

        bool pagingEnableObject(int type, const MWWorld::ConstPtr& ptr, bool enabled);
        void pagingBlacklistObject(int type, const MWWorld::ConstPtr& ptr);
        /// OT3-2064: the distant chunks ask what scripted objects of cells not loaded say of themselves.
        bool pagingAsksScripts() const;
        bool pagingSetSelfStates(std::map<ESM::RefId, bool> hiddenByScript);
        bool pagingCellLeft(const MWWorld::CellStore& cell);
        bool pagingUnlockCache();
        void getPagedRefnums(const osg::Vec4i& activeGrid, std::vector<ESM::RefNum>& out);

        void updateProjectionMatrix();

        void setScreenRes(int width, int height);

        void setNavMeshMode(Settings::NavMeshRenderMode value);

        void setProjectionOffset(const osg::Vec2f& offset)
        {
            mProjectionOffset = offset;
            mUpdateProjectionMatrix = true;
        }
        osg::Vec2f getProjectionOffset() const { return mProjectionOffset; }

    private:
        void updateTextureFiltering();
        void updateAmbient();
        void setFogColor(const osg::Vec4f& color);

        struct WorldspaceChunkMgr
        {
            std::unique_ptr<Terrain::World> mTerrain;
            std::unique_ptr<ObjectPaging> mObjectPaging;
            std::unique_ptr<Groundcover> mGroundcover;
        };

        WorldspaceChunkMgr& getWorldspaceChunkMgr(ESM::RefId worldspace);

        void reportStats() const;

        void updatePbrLite(float dt, const osg::Vec4f& fogColor, bool underwater);

        void updateNavMesh();

        void updateRecastMesh();

        const bool mSkyBlending;

        osg::ref_ptr<osgUtil::IntersectionVisitor> getIntersectionVisitor(osgUtil::Intersector* intersector,
            bool ignorePlayer, bool ignoreActors, bool ignoreTerrain, std::span<const MWWorld::Ptr> ignoreList = {});

        osg::ref_ptr<IntersectionVisitorWithIgnoreList> mIntersectionVisitor;

        osg::ref_ptr<osgViewer::Viewer> mViewer;
        osg::ref_ptr<osg::Group> mRootNode;
        osg::ref_ptr<SceneUtil::LightManager> mSceneRoot;
        Resource::ResourceSystem* mResourceSystem;

        osg::ref_ptr<SceneUtil::WorkQueue> mWorkQueue;

        osg::ref_ptr<osg::Light> mSunLight;

        DetourNavigator::Navigator& mNavigator;
        std::unique_ptr<NavMesh> mNavMesh;
        std::size_t mNavMeshNumber = 0;
        std::unique_ptr<ActorsPaths> mActorsPaths;
        std::unique_ptr<RecastMesh> mRecastMesh;
        std::unique_ptr<Pathgrid> mPathgrid;
        std::unique_ptr<Objects> mObjects;
        std::unique_ptr<Water> mWater;
        std::unordered_map<ESM::RefId, WorldspaceChunkMgr> mWorldspaceChunks;
        Terrain::World* mTerrain;
        std::unique_ptr<TerrainStorage> mTerrainStorage;
        /// OT3-1157: generated normal/gloss maps (web build, [Shaders] web generated normal maps > 0), owned by
        /// the ImageManager; null otherwise (and always on the peer).
        Resource::GeneratedMaps* mGeneratedMaps = nullptr;
        ObjectPaging* mObjectPaging;
        Groundcover* mGroundcover;
        std::unique_ptr<SkyManager> mSky;
        std::unique_ptr<FogManager> mFog;
        osg::ref_ptr<osg::Uniform> mAerialHazeUniform; // OT3-1186: fog.glsl aerialHaze
        std::unique_ptr<ScreenshotManager> mScreenshotManager;
        std::unique_ptr<EffectManager> mEffectManager;
        std::unique_ptr<SceneUtil::ShadowManager> mShadowManager;
        osg::ref_ptr<PostProcessor> mPostProcessor;
        osg::ref_ptr<NpcAnimation> mPlayerAnimation;
        osg::ref_ptr<OwnShadow> mOwnShadow; // OT3-1211: in first person, with [Shadows] web own shadow
        void updateOwnShadow(float dt);

        // OT3-1178: indoors, people's shadows fall away from the lamps near the player (lampaim.hpp).
        void updateLampShadows(float dt);
        SceneUtil::LampAim::Aim mLampAim;
        ESM::RefId mLampCell;
        osg::ref_ptr<SceneUtil::PositionAttitudeTransform> mPlayerNode;
        std::unique_ptr<Camera> mCamera;
        osg::ref_ptr<Debug::DebugDrawer> mDebugDraw;

        osg::ref_ptr<SceneUtil::StateUpdater> mStateUpdater;
        osg::ref_ptr<SceneUtil::SharedUniformStateUpdater> mSharedUniformStateUpdater;
        osg::ref_ptr<SceneUtil::PerViewUniformStateUpdater> mPerViewUniformStateUpdater;

        osg::Vec4f mAmbientColor;
        float mShadeShape = 0.f; ///< OT3-2884
        float mSunVis = 0.f; ///< OT3-1205: as the effects have it (omw.sunVis)
        float mSkyCurve = 0.f; ///< OT3-1209: 0 = off, and in rooms
        float mSkyShare = 0.75f; ///< OT3-3619: MWWorld::NightLight::sSkyShare
        osg::Vec3f mRoomFill; ///< OT3-2791: the part of a dark room's lifted ambient the directional light took over
        float mPbrWetness = 0.f; ///< OT3-1216: the world's wetness ramp (0 dry .. 1 soaked)
        float mPbrLastRain = 0.f; ///< the rain of the frame before, 0 indoors
        bool mPbrWasExposed = false; ///< the frame before was outdoors
        std::unique_ptr<RainCover> mRainCover; ///< OT3-1238: the roofs that keep the rain off; null unless ?dryroof=1
        osg::Vec3f mRainCoverPlace; ///< where the camera was when they were last looked at
        float mNightEyeFactor;

        float mNearClip;
        float mViewDistance;
        WebFog::ViewGlide mFogViewDistance; // OT3-1047: the distance the land fog is clipped to
        bool mFieldOfViewOverridden;
        float mFieldOfViewOverride;
        float mFieldOfView;
        float mFirstPersonFieldOfView;
        bool mUpdateProjectionMatrix = false;
        // OT3-1306 / OT3-1335 / OT3-1315 / OT3-1147 / OT3-1356: the realistic water's per-frame state.
        void updateWaterLook(float dt, const osg::Vec3f& cameraPos);
        float mWaterDaylight = 1.f;
        float mWaterEnclosureTimer = 0.f;
        float mWaterSwampTarget = 0.f;
        bool mWaterLookInit = false;
        WaterLook::Sea mWaterSea; // OT3-2066
        float mWaterK[3] = { 0.f, 0.f, 0.f };
        float mWaterDeep[3] = { 0.f, 0.f, 0.f };
        float mWaterCaustics = 0.f;
        int mWaterOpen = 0; // OT3-2528: directions open to the sea around the camera
        float mWaterSurf = 0.f;
        float mUnderwaterFarCap = 0.f; // OT3-1340: far-plane cap while under water (0 = none)
        unsigned long mUwFrames = 0, mUwFramesUnder = 0; // OT3-1340: frames, and frames under water
        bool mNight = false;
        osg::Vec2f mProjectionOffset;
        const MWWorld::GroundcoverStore& mGroundCoverStore;

        void operator=(const RenderingManager&);
        RenderingManager(const RenderingManager&);
    };

}

#endif
