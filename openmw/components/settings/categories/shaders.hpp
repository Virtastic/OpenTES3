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
        SettingValue<bool> mWebSnowSoft{ mIndex, "Shaders", "web snow soft" }; // OT3-1317, default false
        SettingValue<bool> mWebModellessLightClamp{ mIndex, "Shaders", "web modelless light clamp" };
        SettingValue<bool> mWebParticleClamp{ mIndex, "Shaders", "web particle clamp" };
        SettingValue<bool> mWebFlameGlow{ mIndex, "Shaders", "web flame glow" }; // OT3-1213, default false
        SettingValue<bool> mWebFlameBreath{ mIndex, "Shaders", "web flame breath" }; // OT3-1240, default false
        SettingValue<bool> mWebSelfLitParticles{ mIndex, "Shaders", "web self-lit particles" };
        SettingValue<bool> mWebRestUnseenParticles{ mIndex, "Shaders", "web rest unseen particles" }; // OT3-1720
        SettingValue<bool> mWebSkipBareBones{ mIndex, "Shaders", "web skip bare bones" }; // OT3-2646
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
        // OT3-1238: what stands under a roof stays dry in rain (mwrender/raincover.cpp). The define dryRoofs.
        SettingValue<bool> mWebDryUnderRoofs{ mIndex, "Shaders", "web dry under roofs" };
        SettingValue<bool> mPbrGlass{ mIndex, "Shaders", "pbr glass" };
        SettingValue<bool> mPbrPainted{ mIndex, "Shaders", "pbr painted" };
        // OT3-2885: rough things keep their colour against a low sun (pbrlite_brdf.glsl pbrDullEdge). Not a define.
        SettingValue<bool> mWebDullEdge{ mIndex, "Shaders", "web dull edge" };
        // OT3-3645: the material table's rule for old black iron counts (materials.yaml aged-iron). Read once, at the start.
        SettingValue<bool> mWebAgedIron{ mIndex, "Shaders", "web aged iron" };
        SettingValue<bool> mWebStableLightSets{ mIndex, "Shaders", "web stable light sets" };
        SettingValue<bool> mWebStableSceneState{ mIndex, "Shaders", "web stable scene state" };
        // OT3-2059: an interior lamp's ambient share (lightutil.cpp). Per-light data, not a define.
        SettingValue<float> mWebLampAmbient{ mIndex, "Shaders", "web lamp ambient", makeClampSanitizerFloat(0, 0.5f) };
        // OT3-1178: interior shadows fall away from the lamps (renderingmanager.cpp updateLampShadows). Not a define.
        SettingValue<bool> mWebLampShadow{ mIndex, "Shaders", "web lamp shadow" };
        // OT3-2792: indoors the game's lights for molten rock light the rock around like a lamp (lightutil.cpp). Not a define.
        SettingValue<bool> mWebLavaLight{ mIndex, "Shaders", "web lava light" };
        // OT3-1249: the game's lights that darken take a share of the room's own light (lightutil.cpp). Not a define.
        SettingValue<bool> mWebSoftDarkness{ mIndex, "Shaders", "web soft darkness" };
        // OT3-1195: the least width of a flame's particles on the screen, in pixels (nifosg/leastsize.hpp). Not a define.
        SettingValue<float> mWebParticleMinPixels{ mIndex, "Shaders", "web particle min pixels", makeClampSanitizerFloat(0, 8) };
        // OT3-2791: a dark room's lift goes to its directional light too (webclamps.hpp roomShape). Not a define.
        SettingValue<bool> mWebRoomShape{ mIndex, "Shaders", "web room shape" };
        // OT3-1209, OT3-1225: the sky's gradient on a curve and the haze that has its colour (lib/sky/horizon.glsl). Not a define.
        SettingValue<bool> mWebSkyCurve{ mIndex, "Shaders", "web sky curve" };
        // OT3-2884: outdoors the ambient light follows the direction a surface faces, this strongly (lib/light/skylight.glsl
        // shadeShape). Not a define.
        SettingValue<float> mWebShadeShape{ mIndex, "Shaders", "web shade shape", makeClampSanitizerFloat(0, 2) };
        // OT3-3771: that lift does not make a faint colour a strong one (webclamps.hpp ambientLift). Not a define.
        SettingValue<bool> mWebRoomColour{ mIndex, "Shaders", "web room colour" };
        // OT3-2871: a lamp's light on people stops at full light indoors too (lightmanager.cpp capActorLight). Not a define.
        SettingValue<bool> mWebPeopleCap{ mIndex, "Shaders", "web people cap" };
        // OT3-1142: by night the light comes from Masser (mwworld/nightlight.hpp). Read every frame; not a define.
        SettingValue<bool> mWebMoonLight{ mIndex, "Shaders", "web moon light" };
        // OT3-3617: and part of it from the whole sky, so the shade is not black (sSoftBeam). Read every frame; not a define.
        SettingValue<bool> mWebMoonSoft{ mIndex, "Shaders", "web moon soft" };
        // OT3-3619 (web build): in weathers without a sun the light sinks with the hour, as in the original.
        SettingValue<bool> mWebLowSky{ mIndex, "Shaders", "web low sky" };
        // OT3-3778: a clear night is as dim as the original's (nightlight.hpp unseenHeight). Read every frame; not a define.
        SettingValue<bool> mWebLowNight{ mIndex, "Shaders", "web low night" };
        // OT3-1296: chimney smoke outdoors takes the light of the hour (NifOsg::lightPlume). Not a define.
        SettingValue<bool> mWebPlumeLight{ mIndex, "Shaders", "web plume light" };
        // OT3-1337, OT3-1342: and bends with the wind of the weather and spreads (NifOsg::windPlume). Not a define.
        SettingValue<bool> mWebPlumeWind{ mIndex, "Shaders", "web plume wind" };
        // OT3-1284: the glow of the ash storm's puffs takes the light of the hour (sky.cpp). Not a define.
        SettingValue<bool> mWebAshNight{ mIndex, "Shaders", "web ash night" };
        // OT3-2838: storm dust and snow fade near the eye by the distance alone (sky.cpp). Not a define.
        SettingValue<bool> mWebFullDust{ mIndex, "Shaders", "web full dust" };
        // OT3-1266: steam, mist and smoke thin out close to the eye (nifosg/nifloader.cpp). Not a define.
        SettingValue<bool> mWebSteamFade{ mIndex, "Shaders", "web steam fade" };
        // OT3-3580: new particles are spread over the way of what makes them (nifosg/eventrail.hpp). Not a define.
        SettingValue<bool> mWebEvenTrails{ mIndex, "Shaders", "web even trails" };
        // OT3-1320: blood, dust, steam and exhaust are lit from above (nifosg/particle.cpp turnNormal). Not a define.
        SettingValue<bool> mWebEvenLight{ mIndex, "Shaders", "web even light" };
        // OT3-1256: how many drops break on the ground at a time (sky.cpp createRainSplashes). Needs weather particle occlusion,
        // whose map says where the ground is. Not a define.
        SettingValue<int> mWebRainSplashes{ mIndex, "Shaders", "web rain splashes", makeClampSanitizerInt(0, 600) };
        // OT3-1228: rain beyond the drops (sky.cpp createFarRain). Needs weather particle occlusion. Not a define.
        SettingValue<bool> mWebFarRain{ mIndex, "Shaders", "web far rain" };
        // OT3-1232: lamps light the drops of rain near them (sky.cpp createRain). It gives the rain the define rainPointLighting, a WebGPU
        // module of its own.
        SettingValue<bool> mWebRainLamps{ mIndex, "Shaders", "web rain lamps" };
        // OT3-1291: how many streaks of grit fly past in an ash or blight storm (sky.cpp createStormGrit). Not a define.
        SettingValue<int> mWebStormGrit{ mIndex, "Shaders", "web storm grit", makeClampSanitizerInt(0, 2000) };
        // OT3-1245: the panes of lived-in houses are lit from inside after dark (mwrender/windowlights.cpp). Not a define.
        SettingValue<bool> mWebWindowLight{ mIndex, "Shaders", "web window light" };
        // OT3-1065 C1: wrap + rim on actor skin (NPC race body parts and head, flesh creatures).
        // Not a shader define (r2): off leaves skinAmount 0 on every draw, so objects.frag skips it.
        SettingValue<bool> mActorSkin{ mIndex, "Shaders", "actor skin" };
        // OT3-2475: a ghost is one see-through shape in his own colours (sceneutil/ghostshell.hpp). Not a define.
        SettingValue<bool> mCleanGhosts{ mIndex, "Shaders", "clean ghosts" };
        // OT3-2068: small stars and a faint Milky Way over the vanilla night sky (sky.frag omwStarField).
        SettingValue<bool> mWebStarField{ mIndex, "Shaders", "web star field" };
        // OT3-3716: that field as a mesh, not worked out in every pixel of the sky (mwrender/starfield.hpp).
        SettingValue<bool> mWebStarQuads{ mIndex, "Shaders", "web star quads" };
        // OT3-1253: plants bend in the wind (sceneutil/windsway.hpp).
        SettingValue<bool> mWebWindSway{ mIndex, "Shaders", "web wind sway" };
        // OT3-2213: even materials show their own grain up close (lib/material/grain.glsl). Uniforms, not a define.
        SettingValue<bool> mWebSelfGrain{ mIndex, "Shaders", "web self grain" };
        // OT3-1264: waterfalls let light through and glint (sceneutil/whitewater.hpp). Uniforms, not a define.
        SettingValue<bool> mWebWhiteWater{ mIndex, "Shaders", "web white water" };
        // OT3-1275: the shade painted under trees keeps the sky from the ground, not the sun (mwrender/terrainstorage.cpp,
        // lib/material/treeshade.glsl). The land's vertex colours, not a define. Read when the land is set up.
        SettingValue<bool> mWebTreeShade{ mIndex, "Shaders", "web tree shade" };
        // OT3-1278: and there the ground, wet or dry, mirrors less of the sky (lib/light/pbrlite.glsl). A uniform, not a define.
        SettingValue<bool> mWebWetTreeShade{ mIndex, "Shaders", "web wet tree shade" };
        // OT3-3651: leaves that are drawn cut out get their soft rim back near the player (sceneutil/softrim.hpp). Read once.
        SettingValue<bool> mWebSoftRim{ mIndex, "Shaders", "web soft rim" };
        // OT3-3650: and at a flat angle too, 13 m ahead instead of 4.7. A uniform of 2 instead of 1, not a define.
        SettingValue<bool> mWebFarGrain{ mIndex, "Shaders", "web far grain" };
        // OT3-2511: the relief and material classes of 2026-12-22; false: those before, to compare with.
        SettingValue<bool> mWebNewRelief{ mIndex, "Shaders", "web new relief" };
    };
}

#endif
