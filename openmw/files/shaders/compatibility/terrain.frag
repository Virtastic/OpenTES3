// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

varying vec2 uv;

uniform sampler2D diffuseMap;

#if @normalMap
uniform sampler2D normalMap;
#endif

#if @blendMap
uniform sampler2D blendMap;
#endif

varying float euclideanDepth;
varying float linearDepth;

#define PER_PIXEL_LIGHTING (@normalMap || @specularMap || @forcePPL)

#if !PER_PIXEL_LIGHTING
centroid varying vec3 shadedLighting;
centroid varying vec3 shadedSpecular;
centroid varying vec3 passLighting;
centroid varying vec3 passSpecular;
#else
#include "lib/light/clamp.glsl"
#endif
varying vec3 passViewPos;
varying vec3 passNormal;
#if @useGLES
varying float passClipDist; // water reflection/refraction clip (see objects.vert)
#endif

uniform vec2 screenRes;
uniform float selfGrain; // OT3-2213: 1 = an even material (terrain/material.cpp), 0 at the scene root
uniform float far;

#include "lib/core/fragment.h.glsl"

// OT3-1199/1216: PBR-lite on the ground (per-pixel only): the root's default material, so it is
// matte when dry and wet in rain.
#define PBR_LITE (@pbrLite && PER_PIXEL_LIGHTING)
#if PBR_LITE
#include "lib/light/pbrlite.glsl"
varying vec3 passPbrUp; // world up in view space (terrain.vert)
#endif

#include "vertexcolors.glsl"
#include "lib/material/grain.glsl"
#include "shadows_fragment.glsl"
#if PER_PIXEL_LIGHTING
#include "lib/material/treeshade.glsl"
#endif

#include "lib/material/parallax.glsl"
#include "fog.glsl"
#if PBR_LITE && @dryRoofs
#include "lib/material/wet.glsl"
#endif
#include "lib/util/dither.glsl"
#include "compatibility/normals.glsl"

void main()
{
#if @useGLES
    if (passClipDist < 0.0)
        discard;
#endif
    vec2 adjustedUV = (gl_TextureMatrix[0] * vec4(uv, 0.0, 1.0)).xy;

#if @parallax
    float height = texture2D(normalMap, adjustedUV).a;
    adjustedUV += getParallaxOffset(transpose(normalToViewMatrix) * normalize(-passViewPos), height);
#endif
    vec4 diffuseTex = texture2D(diffuseMap, adjustedUV);
    float share = 1.0;
#if @blendMap
    vec2 blendMapUV = (gl_TextureMatrix[1] * vec4(uv, 0.0, 1.0)).xy;
    share = texture2D(blendMap, blendMapUV).a;
#endif
    // OT3-3650: as in terrain_layers.frag, where the layer does not lie nothing is read for its grain.
    gl_FragData[0] = vec4(diffuseTex.xyz * selfGrainScale(diffuseMap, adjustedUV, dFdx(adjustedUV), dFdy(adjustedUV), share > 0.0 ? selfGrain : 0.0), 1.0);

    // OT3-1275: the land's alpha is no opacity but the open share of the sky (lib/material/treeshade.glsl).
    vec4 diffuseColor = getDiffuseColor();

    gl_FragData[0].a *= share;

#if @normalMap
    vec4 normalTex = texture2D(normalMap, adjustedUV);
    vec3 normal = normalTex.xyz * 2.0 - 1.0;
#if @reconstructNormalZ
    normal.z = sqrt(1.0 - dot(normal.xy, normal.xy));
#endif
    // OT3-1157 (CM3): the relief fades out before the composite LOD border (chunks of a cell and
    // more, from 8192 units, draw no normal map), so it does not end on a line.
    normal = normalize(vec3(normal.xy * (1.0 - smoothstep(6000.0, 8192.0, euclideanDepth)), normal.z));
    vec3 viewNormal = normalToView(normal);
#else
    vec3 viewNormal = normalize(gl_NormalMatrix * passNormal);
#endif

    // OT3-1042: the shadow fade is by the fragment's true distance from the eye, not its view depth:
    // by depth, turning in place swept the fade line across the ground (a spot at the screen edge sits
    // ~1.4x nearer in depth than in the centre), so shadows came and went with no one moving.
    float shadowing = unshadowedLightRatio(euclideanDepth);
    vec3 lighting, specular;
#if !PER_PIXEL_LIGHTING
    lighting = mix(shadedLighting, passLighting, shadowing);
    specular = mix(shadedSpecular, passSpecular, shadowing);
#elif PBR_LITE
    // ---- OT3-1199 PBR-lite (begin): lib/light/pbrlite.glsl, doLightingPbr ------------------------
    vec3 pbrUp = worldUp(passPbrUp); // OT3-3579: rain wets the ground in the mirrored picture too, not the undersides
    float pbrWet = pbrWetness(viewNormal, pbrUp);
#if @dryRoofs
    // OT3-1238: not under a roof.
    if (min(pbrWet, pbrState.w) > 0.0)
        pbrWet *= wetOpenSky((osg_ViewMatrixInverse * vec4(passViewPos, 1.0)).xyz, euclideanDepth);
#endif
    gl_FragData[0].xyz *= 1.0 - PBR_WET_DARKEN * pbrWet;
    float pbrRough = mix(matParams.x, PBR_WET_ROUGHNESS, pbrWet);
    float pbrA = pbrAlpha(pbrRough, viewNormal);
    vec3 pbrF0v = matF0.xyz;
    vec3 diffuseLight, ambientLight, specularLight, glassLight;
    doLightingPbr(gl_FragCoord.xy, passViewPos, viewNormal, pbrF0v, pbrA, 1.0, 0.0, shadowing,
        diffuseLight, ambientLight, specularLight, glassLight);
    lighting = diffuseColor.xyz * diffuseLight * sunOpenShare(diffuseColor.a, euclideanDepth)
        + getAmbientColor().xyz * ambientLight * diffuseColor.a + getEmissionColor().xyz;
    specular = specularLight;
    if (pbrState.x > 0.0)
        specular += pbrAmbientSpecular(normalize(passViewPos), viewNormal, pbrUp, pbrF0v, pbrRough)
            * pbrOpenSky(diffuseColor.a);
    clampLighting(lighting);
    // ---- OT3-1199 PBR-lite (end) ----------------------------------------------------------------
#else
#if @specularMap
    float shininess = 128.0; // TODO: make configurable
    vec3 specularColor = vec3(diffuseTex.a);
#else
    float shininess = gl_FrontMaterial.shininess;
    vec3 specularColor = getSpecularColor().xyz;
#endif
    vec3 diffuseLight, ambientLight, specularLight;
    doLighting(gl_FragCoord.xy, passViewPos, viewNormal, shininess, shadowing, diffuseLight, ambientLight, specularLight);
    lighting = diffuseColor.xyz * diffuseLight * sunOpenShare(diffuseColor.a, euclideanDepth)
        + getAmbientColor().xyz * ambientLight * diffuseColor.a + getEmissionColor().xyz;
    specular = specularColor * specularLight;
    clampLighting(lighting);
#endif

#if PER_PIXEL_LIGHTING
    lighting = snowLight(gl_FragData[0].xyz, lighting); // OT3-1317
#endif
    gl_FragData[0].xyz = gl_FragData[0].xyz * lighting + specular;

    gl_FragData[0] = applyFogAtDistView(gl_FragData[0], euclideanDepth, linearDepth, far, passViewPos);

#if @sceneDither
    // OT3-1104: half an 8-bit step of screen-fixed noise before the 8-bit scene write (lib/util/dither.glsl).
    gl_FragData[0].rgb += omw_dither(gl_FragCoord.xy);
#endif

#if !@disableNormals && @writeNormals
    gl_FragData[1].xyz = viewNormal * 0.5 + 0.5;
#endif

    applyShadowDebugOverlay();
}
