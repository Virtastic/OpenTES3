// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWRENDER_WATER_H
#define OPENMW_MWRENDER_WATER_H

#include <memory>
#include <string_view>
#include <vector>

#include <osg/Vec3d>
#include <osg/Vec3f>
#include <osg/Vec4f>
#include <osg/ref_ptr>

#include <components/settings/settings.hpp>
#include <components/vfs/pathutil.hpp>

#include "../mwworld/ptr.hpp"

#include "fallfoot.hpp"

namespace osg
{
    class Group;
    class PositionAttitudeTransform;
    class Geometry;
    class Node;
    class Callback;
}

namespace osgUtil
{
    class IncrementalCompileOperation;
}

namespace Resource
{
    class ResourceSystem;
}

namespace Terrain
{
    class HeightCullCallback;
}

namespace MWWorld
{
    class CellStore;
    class Ptr;
}

namespace Fallback
{
    class Map;
}

namespace MWRender
{

    class Refraction;
    class Reflection;
    class RippleSimulation;
    class RainSettingsUpdater;
    class Ripples;

    /// Water rendering
    class Water
    {
        osg::ref_ptr<RainSettingsUpdater> mRainSettingsUpdater;

        osg::ref_ptr<osg::Group> mParent;
        osg::ref_ptr<osg::Group> mSceneRoot;
        osg::ref_ptr<osg::PositionAttitudeTransform> mWaterNode;
        osg::ref_ptr<osg::Geometry> mWaterGeom;
        Resource::ResourceSystem* mResourceSystem;
        osg::ref_ptr<osgUtil::IncrementalCompileOperation> mIncrementalCompileOperation;

        std::unique_ptr<RippleSimulation> mSimulation;

        osg::ref_ptr<Refraction> mRefraction;
        osg::ref_ptr<Reflection> mReflection;
        osg::ref_ptr<Ripples> mRipples;

        bool mEnabled;
        bool mToggled;
        float mTop;
        bool mInterior;
        bool mUnderRoof = false; // an interior without a sky
        bool mShowWorld;

        osg::ref_ptr<Terrain::HeightCullCallback> mCullCallback;
        osg::ref_ptr<osg::Callback> mShaderWaterStateSetUpdater;

        osg::Vec3f getSceneNodeCoordinates(int gridX, int gridY);
        void updateVisible();

        void createSimpleWaterStateSet(osg::Node* node, float alpha);

        void createShaderWaterStateSet(osg::Node* node);

        void updateWaterMaterial();

        bool reflectionIsSkyOnly() const; // OT3-1692: exterior at reflection detail 0

        /// OT3-1257: the waterfalls of the loaded cells, whether they end at the water or not (it can rise and sink).
        struct Waterfall
        {
            MWWorld::ConstPtr mPtr;
            FallFoot::Fall mFall;
        };
        std::vector<Waterfall> mWaterfalls;
        double mFallTime = 0; // OT3-1248: seconds of the game, for the throb of their rings

        template <std::size_t Most>
        void stirWaterfalls();

    public:
        Water(osg::Group* parent, osg::Group* sceneRoot, Resource::ResourceSystem* resourceSystem,
            osgUtil::IncrementalCompileOperation* ico);
        ~Water();

        /// The land's answer whether any water is in view. The water's surface is culled by it; its two pictures ask it
        /// themselves (OT3-3577). nullptr: always drawn.
        void setCullCallback(Terrain::HeightCullCallback* callback);

        void listAssetsToPreload(std::vector<VFS::Path::Normalized>& textures);

        void setEnabled(bool enabled);

        bool toggle();

        bool isUnderwater(const osg::Vec3f& pos) const;

        /// adds an emitter, position will be tracked automatically using its scene node
        void addEmitter(const MWWorld::Ptr& ptr, float scale = 1.f, float force = 1.f);
        void removeEmitter(const MWWorld::Ptr& ptr);
        void updateEmitterPtr(const MWWorld::Ptr& old, const MWWorld::Ptr& ptr);
        void emitRipple(const osg::Vec3f& pos);
        /// OT3-1207: a magic bolt went from one place to the next in this frame: it splashes where it meets the water.
        void boltMoved(const osg::Vec3f& before, const osg::Vec3f& after);

        void removeCell(const MWWorld::CellStore* store); ///< remove all emitters and waterfalls in this cell

        /// OT3-1257: called for everything that comes into the scene; keeps it if `model` is a waterfall's.
        void addWaterfall(const MWWorld::Ptr& ptr, std::string_view model);
        void removeWaterfall(const MWWorld::Ptr& ptr);
        const std::vector<Waterfall>& getWaterfalls() const { return mWaterfalls; }

        void clearRipples();

        void changeCell(const MWWorld::CellStore* store);
        void setHeight(const float height);
        void setRainIntensity(const float rainIntensity);

        /// OT3-1306 / OT3-1315 / OT3-1147 / OT3-1356: the realistic water's uniforms for this frame.
        struct Look
        {
            osg::Vec4f mLook; // x caustics, y colour on, z foam, w shore tint
            osg::Vec3f mAbsorb; // per unit
            osg::Vec3f mDeep;
            osg::Vec3f mUnderwaterColour;
            osg::Vec4f mSea; // OT3-2066: x the sea state, y the wind's added wave travel, z the far octave on
        };
        void setLook(const Look& look);
        void setSceneFog(float start, float end, const osg::Vec4f& color);
        /// OT3-1209: the scene's number of lib/sky/horizon.glsl, 0 = off.
        void setSkyCurve(float number);

        void update(float dt, bool paused);

        osg::Vec3d getPosition() const;

        // OT3-1517 IW1: read by the water shader updater (interior lamp glint).
        bool isUnderRoof() const { return mUnderRoof; }
        float getWaterLevel() const { return mTop; }

        void processChangedSettings(const Settings::CategorySettingVector& settings);

        void showWorld(bool show);
    };

}

#endif
