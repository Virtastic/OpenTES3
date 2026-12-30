// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWRENDER_FOGMANAGER_H
#define OPENMW_MWRENDER_FOGMANAGER_H

#include <osg/Vec3f>
#include <osg/Vec4f>

namespace MWWorld
{
    class Cell;
}

namespace MWRender
{
    class FogManager
    {
    public:
        FogManager();

        void configure(float viewDistance, const MWWorld::Cell& cell);
        void configure(float viewDistance, float fogDepth, float underwaterFog, float dlFactor, float dlOffset,
            const osg::Vec4f& color, float hazeHeight = 0.f); // hazeHeight tells the weather to ?stormfog=1 (webfog.hpp)

        osg::Vec4f getFogColor(bool isUnderwater) const;
        /// The weather's fog stands (outdoors, and in a room under the open sky).
        bool isExterior() const { return mExterior; }
        /// OT3-3696: how much of the original's own fog stands in place of ours (0 to 1), and its depth. Before configure() with a weather.
        void setOriginalFog(float share, float depth)
        {
            mOriginalFog = share;
            mOriginalFogDepth = depth;
        }
        float getOriginalFog() const { return mOriginalFog; }
        float getFogStart(bool isUnderwater) const;
        float getFogEnd(bool isUnderwater) const;

        // OT3-1186: the aerial haze of the weather last configured (webaerial.hpp); sigma 0 in an
        // interior, with the setting off, or without distant fog.
        void configureAerialHaze(float fogDepthRatio, float height);
        osg::Vec4f getAerialHaze(bool isUnderwater) const;
        /// OT3-1335 (U2): the underwater fog colour follows the sun and the place: times `lightScale`
        /// (WaterLook::underwaterLightScale) and the region's per-channel tint; (1, {1,1,1}) = the original's.
        void setUnderwaterLook(float lightScale, const osg::Vec3f& tint)
        {
            mUnderwaterLight = lightScale;
            mUnderwaterTint = tint;
        }

        // OT3-1194 F2: the factor RenderingManager::configureAmbient raised this interior's ambient by
        // (SceneUtil::WebClamps::interiorFogBoost); 1 for exteriors. Set before configure(viewDistance, cell).
        void setInteriorFogBoost(float boost) { mInteriorFogBoost = boost; }

        /// OT3-2729: every frame: a room's fog ends before the far plane's blend begins (WebFog::roomFogScale).
        void setRoomReach(float viewDistance, float fadeStart);

    private:
        float mRoomScale = 1.f;
        float mLandFogStart;
        float mLandFogEnd;
        float mUnderwaterFogStart;
        float mUnderwaterFogEnd;
        osg::Vec4f mFogColor;
        osg::Vec4f mUnderwaterColor;
        float mUnderwaterWeight;
        float mUnderwaterIndoorFog;
        float mInteriorFogBoost = 1.f;
        float mDLFactor = 1.f;
        float mDLOffset = 0.f;
        bool mExterior = false;
        float mOriginalFog = 0.f;
        float mOriginalFogDepth = 1.f;
        osg::Vec4f mAerialHaze;
        float mUnderwaterLight = 1.f;
        osg::Vec3f mUnderwaterTint{ 1.f, 1.f, 1.f };
    };
}

#endif
