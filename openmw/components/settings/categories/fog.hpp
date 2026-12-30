// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_COMPONENTS_SETTINGS_CATEGORIES_FOG_H
#define OPENMW_COMPONENTS_SETTINGS_CATEGORIES_FOG_H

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
    struct FogCategory : WithIndex
    {
        using WithIndex::WithIndex;

        SettingValue<bool> mUseDistantFog{ mIndex, "Fog", "use distant fog" };
        SettingValue<float> mDistantLandFogStart{ mIndex, "Fog", "distant land fog start" };
        SettingValue<float> mDistantLandFogEnd{ mIndex, "Fog", "distant land fog end" };
        SettingValue<float> mDistantUnderwaterFogStart{ mIndex, "Fog", "distant underwater fog start" };
        SettingValue<float> mDistantUnderwaterFogEnd{ mIndex, "Fog", "distant underwater fog end" };
        SettingValue<float> mDistantInteriorFogStart{ mIndex, "Fog", "distant interior fog start" };
        SettingValue<float> mDistantInteriorFogEnd{ mIndex, "Fog", "distant interior fog end" };
        // OT3-1326 / OT3-1194 (web build): Morrowind's underwater range, and the interior fog colour lifted with
        // the ambient floor. Both default true; false = upstream.
        SettingValue<bool> mWebClassicUnderwaterFog{ mIndex, "Fog", "web classic underwater fog" };
        SettingValue<bool> mWebInteriorFogBoost{ mIndex, "Fog", "web interior fog boost" };
        SettingValue<bool> mRadialFog{ mIndex, "Fog", "radial fog" };
        SettingValue<bool> mExponentialFog{ mIndex, "Fog", "exponential fog" };
        SettingValue<bool> mSkyBlending{ mIndex, "Fog", "sky blending" };
        SettingValue<float> mSkyBlendingStart{ mIndex, "Fog", "sky blending start",
            makeClampStrictMaxSanitizerFloat(0, 1) };
        SettingValue<osg::Vec2f> mSkyRttResolution{ mIndex, "Fog", "sky rtt resolution" };
        // OT3-1186: the height-aware aerial haze under the land fog (exteriors, distant fog on).
        SettingValue<bool> mWebAerialHaze{ mIndex, "Fog", "web aerial haze" };
        // OT3-2742: on low, which has no haze, a light weather's land fog starts at this fraction of its end; 0 = off.
        SettingValue<float> mWebEarlyFogStart{ mIndex, "Fog", "web early fog start", makeClampSanitizerFloat(0, 1) };
        // OT3-1197: where there is no haze, the fog of ash, blight, blizzard and fog starts at the eye.
        SettingValue<bool> mWebStormFog{ mIndex, "Fog", "web storm fog" };
        // OT3-3696: fog, ash, blight and blizzard hide the land as in the original, not at a fifth to a half of its distance.
        SettingValue<bool> mWebOriginalStorm{ mIndex, "Fog", "web original storm" };
        // OT3-3706: Mournhold's squares have the original's own fog in every weather.
        SettingValue<bool> mWebOriginalCityFog{ mIndex, "Fog", "web original city fog" };
        // OT3-3384: in ash, blight, blizzard and fog nothing is drawn past the end of the fog (needs sky blending).
        SettingValue<bool> mWebStormFar{ mIndex, "Fog", "web storm far" };
    };
}

#endif
