// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "fogmanager.hpp"

#include <algorithm>

#include <components/esm/esmbridge.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm4/loadcell.hpp>
#include <components/fallback/fallback.hpp>
#include <components/sceneutil/util.hpp>
#include <components/settings/values.hpp>

#include "apps/openmw/mwworld/cell.hpp"

#include "webaerial.hpp"
#include "webfog.hpp"

#ifdef __EMSCRIPTEN__
#include <components/sceneutil/webclamps.hpp>
#endif

namespace MWRender
{
    FogManager::FogManager()
        : mLandFogStart(0.f)
        , mLandFogEnd(std::numeric_limits<float>::max())
        , mUnderwaterFogStart(0.f)
        , mUnderwaterFogEnd(std::numeric_limits<float>::max())
        , mFogColor(osg::Vec4f())
        , mUnderwaterColor(Fallback::Map::getColour("Water_UnderwaterColor"))
        , mUnderwaterWeight(Fallback::Map::getFloat("Water_UnderwaterColorWeight"))
        , mUnderwaterIndoorFog(Fallback::Map::getFloat("Water_UnderwaterIndoorFog"))
    {
    }

    void FogManager::configure(float viewDistance, const MWWorld::Cell& cell)
    {
        osg::Vec4f color = SceneUtil::colourFromRGB(cell.getMood().mFogColor);
#ifdef __EMSCRIPTEN__
        // OT3-1194 F2: fade the far walls to a colour as bright as the (floored) room.
        if (Settings::fog().mWebInteriorFogBoost && mInteriorFogBoost != 1.f)
        {
            const float a = color.a();
            color *= mInteriorFogBoost;
            color.a() = a;
        }
#endif
        // OT3-1186: interiors keep their own fog (OT3-1194), never the aerial haze.
        mExterior = false;
        mAerialHaze = osg::Vec4f();
        mOriginalFog = 0.f;

        const float fogDensity = cell.getMood().mFogDensity;
        if (Settings::fog().mUseDistantFog)
        {
            float density = std::max(0.2f, fogDensity);
            mLandFogStart = Settings::fog().mDistantInteriorFogEnd * (1.0f - density)
                + Settings::fog().mDistantInteriorFogStart * density;
            mLandFogEnd = Settings::fog().mDistantInteriorFogEnd;
            mUnderwaterFogStart = Settings::fog().mDistantUnderwaterFogStart;
            mUnderwaterFogEnd = Settings::fog().mDistantUnderwaterFogEnd;
#ifdef __EMSCRIPTEN__
            // OT3-1326 U1: Morrowind's underwater range indoors (Water_UnderwaterIndoorFog).
            if (Settings::fog().mWebClassicUnderwaterFog)
            {
                const auto uw = SceneUtil::WebClamps::classicUnderwaterFog(viewDistance, mUnderwaterIndoorFog);
                mUnderwaterFogStart = uw.mStart;
                mUnderwaterFogEnd = uw.mEnd;
            }
#endif
            mFogColor = color;
        }
        else
            configure(viewDistance, fogDensity, mUnderwaterIndoorFog, 1.0f, 0.0f, color);
    }

    void FogManager::configure(float viewDistance, float fogDepth, float underwaterFog, float dlFactor, float dlOffset,
        const osg::Vec4f& color, [[maybe_unused]] float hazeHeight)
    {
        if (Settings::fog().mUseDistantFog)
        {
#ifdef __EMSCRIPTEN__
            // OT3-917: the weather's visibility is the same on every quality tier, clipped to the
            // distance drawn (the tier's, or the Options slider's), so the land always ends in fog.
            const WebFog::Range land = WebFog::distantLandFog(Settings::fog().mDistantLandFogStart,
                Settings::fog().mDistantLandFogEnd, dlFactor, dlOffset, viewDistance);
            const float weatherEnd = dlFactor * (1.0f - dlOffset) * Settings::fog().mDistantLandFogEnd;
            mLandFogStart = WebFog::earlyFogStart(land, weatherEnd, Settings::fog().mWebEarlyFogStart);
            mLandFogEnd = land.mEnd;
            if (Settings::fog().mWebStormFog)
                mLandFogStart = WebFog::stormFogStart({ mLandFogStart, mLandFogEnd }, weatherEnd, hazeHeight);
            if (mOriginalFog > 0.f) // OT3-3696: setOriginalFog
            {
                const WebFog::Range original
                    = WebFog::originalFog({ mLandFogStart, mLandFogEnd }, mOriginalFogDepth, viewDistance, mOriginalFog);
                mLandFogStart = original.mStart;
                mLandFogEnd = original.mEnd;
            }
#else
            mLandFogStart
                = dlFactor * (Settings::fog().mDistantLandFogStart - dlOffset * Settings::fog().mDistantLandFogEnd);
            mLandFogEnd = dlFactor * (1.0f - dlOffset) * Settings::fog().mDistantLandFogEnd;
#endif
            mUnderwaterFogStart = Settings::fog().mDistantUnderwaterFogStart;
            mUnderwaterFogEnd = Settings::fog().mDistantUnderwaterFogEnd;
#ifdef __EMSCRIPTEN__
            // OT3-1326 U1: Morrowind's underwater range outdoors (the weather's hourly underwater fog),
            // the same formula as the branch below; the settings pair reached 2457.6 units at most.
            if (Settings::fog().mWebClassicUnderwaterFog)
            {
                const auto uw = SceneUtil::WebClamps::classicUnderwaterFog(viewDistance, underwaterFog);
                mUnderwaterFogStart = uw.mStart;
                mUnderwaterFogEnd = uw.mEnd;
            }
#endif
        }
        else
        {
            if (fogDepth == 0.0)
            {
                mLandFogStart = 0.0f;
                mLandFogEnd = std::numeric_limits<float>::max();
            }
            else
            {
                mLandFogStart = viewDistance * (1 - fogDepth);
                mLandFogEnd = viewDistance;
            }
            mUnderwaterFogStart = std::min(viewDistance, 7168.f) * (1 - underwaterFog);
            mUnderwaterFogEnd = std::min(viewDistance, 7168.f);
        }
        mFogColor = color;
        mDLFactor = dlFactor;
        mDLOffset = dlOffset;
        mExterior = true;
    }

    void FogManager::configureAerialHaze(float fogDepthRatio, float height)
    {
        if (!mExterior || !Settings::fog().mUseDistantFog || !Settings::fog().mWebAerialHaze)
        {
            mAerialHaze = osg::Vec4f();
            return;
        }
        const WebAerial::Params p = WebAerial::params(
            mDLFactor, mDLOffset, Settings::fog().mDistantLandFogEnd, fogDepthRatio, height);
        mAerialHaze = osg::Vec4f(p.mSigma * WebFog::hazeLeft(mOriginalFog), p.mStart, p.mHeight, 0.f);
    }

    osg::Vec4f FogManager::getAerialHaze(bool isUnderwater) const
    {
        return isUnderwater ? osg::Vec4f(0.f, 0.f, 1800.f, 0.f) : mAerialHaze;
    }

    void FogManager::setRoomReach(float viewDistance, float fadeStart)
    {
#ifdef __EMSCRIPTEN__
        // Not where a weather's fog stands (outdoors, and Mournhold under its sky): distantLandFog clips that one.
        mRoomScale = mExterior ? 1.f : WebFog::roomFogScale(mLandFogEnd, viewDistance, fadeStart);
#endif
    }

    float FogManager::getFogStart(bool isUnderwater) const
    {
        return isUnderwater ? mUnderwaterFogStart : mLandFogStart * mRoomScale;
    }

    float FogManager::getFogEnd(bool isUnderwater) const
    {
        return isUnderwater ? mUnderwaterFogEnd : mLandFogEnd * mRoomScale;
    }

    osg::Vec4f FogManager::getFogColor(bool isUnderwater) const
    {
        if (isUnderwater)
        {
            // OT3-1335 (U2): the original's 0.85/0.15 blend, then the sun's light and the region's tint.
            const osg::Vec4f base = mUnderwaterColor * mUnderwaterWeight + mFogColor * (1.f - mUnderwaterWeight);
            return osg::Vec4f(base.x() * mUnderwaterLight * mUnderwaterTint.x(),
                base.y() * mUnderwaterLight * mUnderwaterTint.y(), base.z() * mUnderwaterLight * mUnderwaterTint.z(),
                base.w());
        }

        return mFogColor;
    }
}
