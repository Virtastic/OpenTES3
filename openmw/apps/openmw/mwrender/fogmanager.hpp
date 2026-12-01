// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_MWRENDER_FOGMANAGER_H
#define OPENMW_MWRENDER_FOGMANAGER_H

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
            const osg::Vec4f& color);

        osg::Vec4f getFogColor(bool isUnderwater) const;
        float getFogStart(bool isUnderwater) const;
        float getFogEnd(bool isUnderwater) const;

        // OT3-1186: the aerial haze of the weather last configured (webaerial.hpp); sigma 0 in an
        // interior, with the setting off, or without distant fog.
        void configureAerialHaze(float fogDepthRatio, float height);
        osg::Vec4f getAerialHaze(bool isUnderwater) const;

    private:
        float mLandFogStart;
        float mLandFogEnd;
        float mUnderwaterFogStart;
        float mUnderwaterFogEnd;
        osg::Vec4f mFogColor;
        osg::Vec4f mUnderwaterColor;
        float mUnderwaterWeight;
        float mUnderwaterIndoorFog;
        float mDLFactor = 1.f;
        float mDLOffset = 0.f;
        bool mExterior = false;
        osg::Vec4f mAerialHaze;
    };
}

#endif
