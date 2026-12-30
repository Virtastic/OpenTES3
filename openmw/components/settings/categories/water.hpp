// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_COMPONENTS_SETTINGS_CATEGORIES_WATER_H
#define OPENMW_COMPONENTS_SETTINGS_CATEGORIES_WATER_H

#include <components/settings/sanitizerimpl.hpp>
#include <components/settings/settingvalue.hpp>

#include <osg/Math>
#include <osg/Vec2f>
#include <osg/Vec3f>

#include <cstdint>
#include <string>
#include <string_view>

namespace Settings
{
    struct WaterCategory : WithIndex
    {
        using WithIndex::WithIndex;

        SettingValue<bool> mShader{ mIndex, "Water", "shader" };
        SettingValue<int> mRttSize{ mIndex, "Water", "rtt size", makeMaxSanitizerInt(1) };
        SettingValue<bool> mRefraction{ mIndex, "Water", "refraction" };
        SettingValue<int> mReflectionDetail{ mIndex, "Water", "reflection detail", makeClampSanitizerInt(0, 5) };
        SettingValue<int> mRainRippleDetail{ mIndex, "Water", "rain ripple detail", makeClampSanitizerInt(0, 2) };
        SettingValue<float> mSmallFeatureCullingPixelSize{ mIndex, "Water", "small feature culling pixel size",
            makeMaxStrictSanitizerFloat(0) };
        SettingValue<float> mRefractionScale{ mIndex, "Water", "refraction scale", makeClampSanitizerFloat(0, 1) };
        SettingValue<bool> mSunlightScattering{ mIndex, "Water", "sunlight scattering" };
        SettingValue<bool> mWobblyShores{ mIndex, "Water", "wobbly shores" };
        SettingValue<bool> mWebInteriorLampGlint{ mIndex, "Water", "web interior lamp glint" };
        // OT3-1315 / OT3-1306 / OT3-1147: the web's realistic water (waterlook.hpp).
        SettingValue<bool> mWebCaustics{ mIndex, "Water", "web caustics" };
        SettingValue<int> mWebWaterColour{ mIndex, "Water", "web water colour", makeClampSanitizerInt(0, 2) };
        SettingValue<bool> mWebShoreFoam{ mIndex, "Water", "web shore foam" };
        // OT3-2067: the shallows' tint and the soft waterline (only where web water colour = 2).
        SettingValue<float> mWebReflectionDistance{ mIndex, "Water", "web reflection distance",
            makeMaxSanitizerFloat(0) };
        // OT3-1529: how far the refraction draws the world while the eye is above the water (0 = no limit).
        SettingValue<float> mWebRefractionDistance{ mIndex, "Water", "web refraction distance",
            makeMaxSanitizerFloat(0) };
        // OT3-2486: false = the refraction leaves the sky out while the eye is above the water.
        SettingValue<bool> mWebRefractionSky{ mIndex, "Water", "web refraction sky" };
        // OT3-3577: false = the mirror and the refraction are drawn also in frames that show no water.
        SettingValue<bool> mWebSkipUnseen{ mIndex, "Water", "web skip unseen pictures" };
        SettingValue<bool> mWebShoreTint{ mIndex, "Water", "web shore tint" };
        SettingValue<bool> mWebWaterHue{ mIndex, "Water", "web water hue" }; // OT3-3643
        // OT3-2066: 1 = the sea follows the weather's wind; 2 = also the far sea's larger octave (one more read).
        SettingValue<int> mWebSeaState{ mIndex, "Water", "web sea state", makeClampSanitizerInt(0, 2) };
        // OT3-1174 (WR1): the ripple map's size (512 on the page's low tier, at 5 units a texel and
        // 30 Hz; 1024 else) and its sleep after 4 s without a stamp (false: the old every-frame passes).
        SettingValue<int> mRippleMapSize{ mIndex, "Water", "ripple map size", makeEnumSanitizerInt({ 512, 1024 }) };
        SettingValue<bool> mWebRippleSleep{ mIndex, "Water", "web ripple sleep" };
        // OT3-1180 (WR2): run the ripple simulation at the map's rate (up to two steps a frame) below
        // it; false = the old one step a frame whenever a tick is due.
        SettingValue<bool> mWebRippleFixedStep{ mIndex, "Water", "web ripple fixed step" };
        // OT3-1196: a body's ring in the water by its size and speed (ripplebody.hpp); false = one ring for all.
        SettingValue<bool> mWebRippleBodies{ mIndex, "Water", "web ripple bodies" };
        // OT3-1257: white churn where a waterfall lands in the water (fallfoot.hpp).
        SettingValue<bool> mWebFallFoam{ mIndex, "Water", "web fall foam" };
        // OT3-1248: a waterfall that lands in the water makes rings in it (fallfoot.hpp).
        SettingValue<bool> mWebFallRipples{ mIndex, "Water", "web fall ripples" };
        // OT3-1207: drops and foam where a body, an arrow or a bolt goes into the water. Read when the world is made.
        SettingValue<bool> mWebBodySplash{ mIndex, "Water", "web body splash" };
        // OT3-1215: foam behind who wades or swims. Read when the world is made.
        SettingValue<bool> mWebWakeFoam{ mIndex, "Water", "web wake foam" };
    };
}

#endif
