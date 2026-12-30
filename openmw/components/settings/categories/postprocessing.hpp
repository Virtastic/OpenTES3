#ifndef OPENMW_COMPONENTS_SETTINGS_CATEGORIES_POSTPROCESSING_H
#define OPENMW_COMPONENTS_SETTINGS_CATEGORIES_POSTPROCESSING_H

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
    struct PostProcessingCategory : WithIndex
    {
        using WithIndex::WithIndex;

        SettingValue<bool> mEnabled{ mIndex, "Post Processing", "enabled" };
        SettingValue<std::vector<std::string>> mChain{ mIndex, "Post Processing", "chain" };
        SettingValue<float> mAutoExposureSpeed{ mIndex, "Post Processing", "auto exposure speed",
            makeMaxStrictSanitizerFloat(0.0001f) };
        SettingValue<bool> mTransparentPostpass{ mIndex, "Post Processing", "transparent postpass" };
        // OT3-1068: shaders/edgeaa.omwfx appended after the chain (PostProcessor::loadChain).
        SettingValue<bool> mEdgeAntialiasing{ mIndex, "Post Processing", "edge antialiasing" };
        // OT3-2069 (web build): shaders/smaa.omwfx in edgeaa's place (the switch above turns off either).
        SettingValue<bool> mWebSmaa{ mIndex, "Post Processing", "web smaa" };
        SettingValue<bool> mWebCalmLeaves{ mIndex, "Post Processing", "web calm leaves" }; // OT3-3219: edgeaa only
        // OT3-3672 (web build): either of the two at the world's own size where the canvas has another.
        SettingValue<bool> mWebWorldEdges{ mIndex, "Post Processing", "web world edges" };
        // OT3-1133 (web build): contact shadows of the sun (shaders/contact.omwfx). Read when the chain loads.
        SettingValue<bool> mWebContactShadows{ mIndex, "Post Processing", "web contact shadows" };
        // OT3-1205 (web build): the clouds of a Cloudy day shade the land (shaders/cloudshade.omwfx). Read at the start.
        SettingValue<bool> mWebCloudShade{ mIndex, "Post Processing", "web cloud shade" };
        // OT3-1110 (web build): an RGBA16F scene target, and the white point of adjustments' shoulder.
        SettingValue<bool> mWebFloatScene{ mIndex, "Post Processing", "web float scene" };
        SettingValue<float> mWebWhitePoint{ mIndex, "Post Processing", "web white point",
            makeClampSanitizerFloat(1, 16) };
        // OT3-1110 steps 2 and 3 (web build): the filmic curve with the light's exposure, and eye
        // adaptation (shaders/eyeadapt.omwfx) with its clamps in stops; both only on the float scene.
        SettingValue<bool> mWebFilmic{ mIndex, "Post Processing", "web filmic" };
        SettingValue<bool> mWebLampColour{ mIndex, "Post Processing", "web lamp colour" }; // OT3-2898, default true
        SettingValue<bool> mWebDayColour{ mIndex, "Post Processing", "web day colour" }; // OT3-2529, default false
        SettingValue<bool> mWebEyeAdaptation{ mIndex, "Post Processing", "web eye adaptation" };
        SettingValue<bool> mWebSnowEye{ mIndex, "Post Processing", "web snow eye" }; // OT3-3770, default false
        SettingValue<float> mWebAdaptationBrighten{ mIndex, "Post Processing", "web adaptation brighten",
            makeClampSanitizerFloat(0, 2) };
        SettingValue<float> mWebAdaptationDarken{ mIndex, "Post Processing", "web adaptation darken",
            makeClampSanitizerFloat(0, 3) };
    };
}

#endif
