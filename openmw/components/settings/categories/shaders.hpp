// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_COMPONENTS_SETTINGS_CATEGORIES_SHADERS_H
#define OPENMW_COMPONENTS_SETTINGS_CATEGORIES_SHADERS_H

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
    struct ShadersCategory : WithIndex
    {
        using WithIndex::WithIndex;

        SettingValue<bool> mForcePerPixelLighting{ mIndex, "Shaders", "force per pixel lighting" };
        SettingValue<bool> mClampLighting{ mIndex, "Shaders", "clamp lighting" };
        SettingValue<bool> mParticlePointLighting{ mIndex, "Shaders", "particle point lighting" };
        SettingValue<bool> mAutoUseObjectNormalMaps{ mIndex, "Shaders", "auto use object normal maps" };
        SettingValue<bool> mAutoUseObjectSpecularMaps{ mIndex, "Shaders", "auto use object specular maps" };
        SettingValue<bool> mAutoUseTerrainNormalMaps{ mIndex, "Shaders", "auto use terrain normal maps" };
        SettingValue<bool> mAutoUseTerrainSpecularMaps{ mIndex, "Shaders", "auto use terrain specular maps" };
        SettingValue<std::string> mNormalMapPattern{ mIndex, "Shaders", "normal map pattern" };
        SettingValue<std::string> mNormalHeightMapPattern{ mIndex, "Shaders", "normal height map pattern" };
        SettingValue<std::string> mSpecularMapPattern{ mIndex, "Shaders", "specular map pattern" };
        SettingValue<std::string> mTerrainSpecularMapPattern{ mIndex, "Shaders", "terrain specular map pattern" };
        SettingValue<bool> mApplyLightingToEnvironmentMaps{ mIndex, "Shaders", "apply lighting to environment maps" };
        // OT3-1170 (G1): the enchantment glow is its own texture slot (glowMap), added after lighting
        // (an emission). false = the old envMap slot, lit like a reflection (the A/B, page ?glowlit=1).
        SettingValue<bool> mEnchantGlowEmissive{ mIndex, "Shaders", "enchant glow emissive" };
        SettingValue<bool> mClusteredLighting{ mIndex, "Shaders", "clustered lighting" };
        SettingValue<bool> mClassicFalloff{ mIndex, "Shaders", "classic falloff" };
        SettingValue<bool> mMatchSunlightToSun{ mIndex, "Shaders", "match sunlight to sun" };
        SettingValue<float> mLightRadiusMultiplier{ mIndex, "Shaders", "light radius multiplier",
            makeClampSanitizerFloat(1, 100) };
        SettingValue<float> mMaximumLightDistance{ mIndex, "Shaders", "maximum light distance",
            makeMaxSanitizerFloat(0) };
        SettingValue<float> mLightFadeStart{ mIndex, "Shaders", "light fade start", makeClampSanitizerFloat(0, 1) };
        SettingValue<int> mMaxLights{ mIndex, "Shaders", "max lights", makeClampSanitizerInt(2, 64) };
        SettingValue<float> mMinimumInteriorBrightness{ mIndex, "Shaders", "minimum interior brightness",
            makeClampSanitizerFloat(0, 1) };
        // OT3-1065 rank 6 (web build): the original's clamps. All default true; false = upstream.
        SettingValue<bool> mWebLightDayCap{ mIndex, "Shaders", "web light day cap" };
        SettingValue<bool> mWebSunCap{ mIndex, "Shaders", "web sun cap" }; // OT3-2456, default false
        SettingValue<bool> mWebModellessLightClamp{ mIndex, "Shaders", "web modelless light clamp" };
        SettingValue<bool> mWebParticleClamp{ mIndex, "Shaders", "web particle clamp" };
        SettingValue<bool> mWebSelfLitParticles{ mIndex, "Shaders", "web self-lit particles" };
        SettingValue<bool> mWebWhiteMaterial{ mIndex, "Shaders", "web white material" }; // OT3-1542
        SettingValue<bool> mAntialiasAlphaTest{ mIndex, "Shaders", "antialias alpha test" };
        SettingValue<bool> mAdjustCoverageForAlphaTest{ mIndex, "Shaders", "adjust coverage for alpha test" };
        SettingValue<bool> mSoftParticles{ mIndex, "Shaders", "soft particles" };
        SettingValue<bool> mWeatherParticleOcclusion{ mIndex, "Shaders", "weather particle occlusion" };
        // OT3-1260 (SP3): the soft weather particles (storm puffs) fade out near the eye instead of
        // popping at the near plane. false = the old soft effect (ground and walls only).
        SettingValue<bool> mWeatherParticleEyeFade{ mIndex, "Shaders", "weather particle eye fade" };
        SettingValue<float> mWeatherParticleOcclusionSmallFeatureCullingPixelSize{ mIndex, "Shaders",
            "weather particle occlusion small feature culling pixel size" };
        // OT3-1104 (web build): half an 8-bit step of noise on the scene write (lib/util/dither.glsl).
        SettingValue<bool> mWebSceneDither{ mIndex, "Shaders", "web scene dither" };
        // OT3-1175 (O1): split the sun's light by the weather's Glare_View into a shadowed direct part and an
        // unshadowed sky part (lib/light/skylight.glsl), so overcast weather has no hard sun shadows.
        SettingValue<bool> mWeatherLight{ mIndex, "Shaders", "weather light" };
        // OT3-1157 (web build): normal (and gloss) maps generated in idle time from the diffuse textures.
        // 0 off; 1 normals at half size (at most 128 px); 2 normals at full size (at most 256 px) + gloss.
        SettingValue<int> mWebGeneratedNormalMaps{ mIndex, "Shaders", "web generated normal maps",
            makeClampSanitizerInt(0, 2) };
        SettingValue<int> mWebGeneratedMapsBudget{ mIndex, "Shaders", "web generated maps budget",
            makeClampSanitizerInt(0, 1024) };
        SettingValue<float> mWebGeneratedMapsFrameMs{ mIndex, "Shaders", "web generated maps frame ms",
            makeClampSanitizerFloat(0, 1000) };
        // OT3-1199 and siblings: PBR-lite materials (GGX + Schlick from the material class of
        // materials.yaml). "pbr lite" is a shader define (read at startup); the rest are uniforms.
        SettingValue<bool> mPbrLite{ mIndex, "Shaders", "pbr lite" };
        SettingValue<bool> mPbrAmbientSpecular{ mIndex, "Shaders", "pbr ambient specular" };
        SettingValue<bool> mPbrWetness{ mIndex, "Shaders", "pbr wetness" };
        SettingValue<bool> mPbrGlass{ mIndex, "Shaders", "pbr glass" };
        SettingValue<bool> mPbrPainted{ mIndex, "Shaders", "pbr painted" };
        SettingValue<bool> mWebStableLightSets{ mIndex, "Shaders", "web stable light sets" };
        SettingValue<bool> mWebStableSceneState{ mIndex, "Shaders", "web stable scene state" };
        // OT3-2059: an interior lamp's ambient share (lightutil.cpp). Per-light data, not a define.
        SettingValue<float> mWebLampAmbient{ mIndex, "Shaders", "web lamp ambient", makeClampSanitizerFloat(0, 0.5f) };
        // OT3-1178: interior shadows fall away from the lamps (renderingmanager.cpp updateLampShadows). Not a define.
        SettingValue<bool> mWebLampShadow{ mIndex, "Shaders", "web lamp shadow" };
        // OT3-2792: indoors the game's lights for molten rock light the rock around like a lamp (lightutil.cpp). Not a define.
        SettingValue<bool> mWebLavaLight{ mIndex, "Shaders", "web lava light" };
        // OT3-2791: a dark room's lift goes to its directional light too (webclamps.hpp roomShape). Not a define.
        SettingValue<bool> mWebRoomShape{ mIndex, "Shaders", "web room shape" };
        // OT3-2871: a lamp's light on people stops at full light indoors too (lightmanager.cpp capActorLight). Not a define.
        SettingValue<bool> mWebPeopleCap{ mIndex, "Shaders", "web people cap" };
        // OT3-1142: by night the light comes from Masser (mwworld/nightlight.hpp). Read every frame; not a define.
        SettingValue<bool> mWebMoonLight{ mIndex, "Shaders", "web moon light" };
        // OT3-1296: chimney smoke outdoors takes the light of the hour (NifOsg::lightPlume). Not a define.
        SettingValue<bool> mWebPlumeLight{ mIndex, "Shaders", "web plume light" };
        // OT3-1065 C1: wrap + rim on actor skin (NPC race body parts and head, flesh creatures).
        // Not a shader define (r2): off leaves skinAmount 0 on every draw, so objects.frag skips it.
        SettingValue<bool> mActorSkin{ mIndex, "Shaders", "actor skin" };
        // OT3-2475: a ghost is one see-through shape in his own colours (sceneutil/ghostshell.hpp). Not a define.
        SettingValue<bool> mCleanGhosts{ mIndex, "Shaders", "clean ghosts" };
        // OT3-2068: small stars and a faint Milky Way over the vanilla night sky (sky.frag omwStarField).
        SettingValue<bool> mWebStarField{ mIndex, "Shaders", "web star field" };
        // OT3-1253: plants bend in the wind (sceneutil/windsway.hpp).
        SettingValue<bool> mWebWindSway{ mIndex, "Shaders", "web wind sway" };
        // OT3-2213: even materials show their own grain up close (lib/material/grain.glsl). Uniforms, not a define.
        SettingValue<bool> mWebSelfGrain{ mIndex, "Shaders", "web self grain" };
        // OT3-2511: the relief and material classes of 2026-12-22; false: those before, to compare with.
        SettingValue<bool> mWebNewRelief{ mIndex, "Shaders", "web new relief" };
    };
}

#endif
