// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
// OT3-1073 (web): up to four terrain texture layers in one pass (terrain/material.cpp
// createGroupedPasses). terrain.frag draws one layer a pass, lit, fogged and blended by its
// blendmap: SRC_ALPHA, ZERO for the first layer and SRC_ALPHA, ONE after, so the framebuffer sums
// w_i * lit(tex_i). Here the group's layers are summed first, rgb = sum(w_i * tex_i) / W with
// alpha = W (W = sum of the group's w_i), and lit and fogged once: the same blend then adds
// W * lit(sum / W) = sum(w_i * lit(tex_i)), as lighting, specular and fog are linear in the
// colour. A chunk with a specular or parallax map, or a normal map of three channels (a mod), keeps terrain.frag.
// With normalMap = 1 ([Terrain] web ground one pass: maps of two channels, as the page makes them, so always with
// reconstructNormalZ = 1) the group's weights come in one texture, blendMap (r, g, b, a = layer 0 to 3), and layer k's
// normal map lies where its blendmap was: nine units for the ground and at most seven for shadows, roofs, sky and depth.
// The normals are summed by weight like the colours, so where one layer lies the picture is terrain.frag's, and where two
// meet their relief blends instead of their light. This key must never fall back to the one without normalMap (it would
// read weights from textures that are not there): every one is baked for two shadow maps (wasm-build/webgpu/
// permutations.mjs, keycheck.mjs), and with fewer the engine keeps terrain.frag (terrain/material.cpp).
#version 120

#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

varying vec2 uv;

uniform sampler2D diffuseMap;
uniform sampler2D blendMap;
#if @normalMap
uniform vec4 layerRelief; // 1 = that layer has a normal map, 0 = its unit holds a flat one
uniform sampler2D normalMap;
#if @layerCount > 1
uniform sampler2D diffuseMap1;
uniform sampler2D normalMap1;
#endif
#if @layerCount > 2
uniform sampler2D diffuseMap2;
uniform sampler2D normalMap2;
#endif
#if @layerCount > 3
uniform sampler2D diffuseMap3;
uniform sampler2D normalMap3;
#endif

vec3 layerNormal(vec2 code, float relief)
{
    vec2 slope = (code * 2.0 - 1.0) * relief;
    return vec3(slope, sqrt(max(1.0 - dot(slope, slope), 0.0)));
}
#else
#if @layerCount > 1
uniform sampler2D diffuseMap1;
uniform sampler2D blendMap1;
#endif
#if @layerCount > 2
uniform sampler2D diffuseMap2;
uniform sampler2D blendMap2;
#endif
#if @layerCount > 3
uniform sampler2D diffuseMap3;
uniform sampler2D blendMap3;
#endif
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
uniform float far;
uniform vec4 layerGrain; // OT3-2213: 1 = that layer is an even material (terrain/material.cpp), 0 at the scene root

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

#include "fog.glsl"
#if PBR_LITE && @dryRoofs
#include "lib/material/wet.glsl"
#endif
#if @normalMap
#include "lib/util/dither.glsl"
#endif
#include "compatibility/normals.glsl"

void main()
{
#if @useGLES
    if (passClipDist < 0.0)
        discard;
#endif
    vec2 adjustedUV = (gl_TextureMatrix[0] * vec4(uv, 0.0, 1.0)).xy;
    vec2 blendMapUV = (gl_TextureMatrix[1] * vec4(uv, 0.0, 1.0)).xy;

    // OT3-2213: a layer that does not lie here (most do not) reads nothing for its grain.
    vec2 uvDx = dFdx(adjustedUV);
    vec2 uvDy = dFdy(adjustedUV);

#if @normalMap
    vec4 weights = texture2D(blendMap, blendMapUV); // 0 for a layer the group does not have
    vec3 layers = texture2D(diffuseMap, adjustedUV).xyz * weights.x * selfGrainScale(diffuseMap, adjustedUV, uvDx, uvDy, weights.x > 0.0 ? layerGrain.x : 0.0);
#if @layerCount > 1
    layers += texture2D(diffuseMap1, adjustedUV).xyz * weights.y * selfGrainScale(diffuseMap1, adjustedUV, uvDx, uvDy, weights.y > 0.0 ? layerGrain.y : 0.0);
#endif
#if @layerCount > 2
    layers += texture2D(diffuseMap2, adjustedUV).xyz * weights.z * selfGrainScale(diffuseMap2, adjustedUV, uvDx, uvDy, weights.z > 0.0 ? layerGrain.z : 0.0);
#endif
#if @layerCount > 3
    layers += texture2D(diffuseMap3, adjustedUV).xyz * weights.w * selfGrainScale(diffuseMap3, adjustedUV, uvDx, uvDy, weights.w > 0.0 ? layerGrain.w : 0.0);
#endif
    float coverage = dot(weights, vec4(1.0));
#else
    float weight = texture2D(blendMap, blendMapUV).a;
    vec3 layers = texture2D(diffuseMap, adjustedUV).xyz * weight * selfGrainScale(diffuseMap, adjustedUV, uvDx, uvDy, weight > 0.0 ? layerGrain.x : 0.0);
    float coverage = weight;
#if @layerCount > 1
    weight = texture2D(blendMap1, blendMapUV).a;
    layers += texture2D(diffuseMap1, adjustedUV).xyz * weight * selfGrainScale(diffuseMap1, adjustedUV, uvDx, uvDy, weight > 0.0 ? layerGrain.y : 0.0);
    coverage += weight;
#endif
#if @layerCount > 2
    weight = texture2D(blendMap2, blendMapUV).a;
    layers += texture2D(diffuseMap2, adjustedUV).xyz * weight * selfGrainScale(diffuseMap2, adjustedUV, uvDx, uvDy, weight > 0.0 ? layerGrain.z : 0.0);
    coverage += weight;
#endif
#if @layerCount > 3
    weight = texture2D(blendMap3, blendMapUV).a;
    layers += texture2D(diffuseMap3, adjustedUV).xyz * weight * selfGrainScale(diffuseMap3, adjustedUV, uvDx, uvDy, weight > 0.0 ? layerGrain.w : 0.0);
    coverage += weight;
#endif
#endif
    // Where none of the group's layers lies (coverage 0) the colour is never seen (alpha 0 blends
    // nothing in), but it must not be a NaN: 0 * NaN is NaN in the blend.
    gl_FragData[0] = vec4(layers / max(coverage, 0.00001), coverage);

    // OT3-1275: the alpha is the open share of the sky, as in terrain.frag.
    vec4 diffuseColor = getDiffuseColor();

#if @normalMap
    vec3 normal = layerNormal(texture2D(normalMap, adjustedUV).xy, layerRelief.x) * weights.x;
#if @layerCount > 1
    normal += layerNormal(texture2D(normalMap1, adjustedUV).xy, layerRelief.y) * weights.y;
#endif
#if @layerCount > 2
    normal += layerNormal(texture2D(normalMap2, adjustedUV).xy, layerRelief.z) * weights.z;
#endif
#if @layerCount > 3
    normal += layerNormal(texture2D(normalMap3, adjustedUV).xy, layerRelief.w) * weights.w;
#endif
    // The relief fades out before the composite maps, as in terrain.frag. The last term: no NaN where no layer lies.
    normal = normalize(vec3(normal.xy * (1.0 - smoothstep(6000.0, 8192.0, euclideanDepth)), normal.z + 0.00001));
    vec3 viewNormal = normalToView(normal);
#else
    vec3 viewNormal = normalize(gl_NormalMatrix * passNormal);
#endif

    // OT3-1042: the shadow fade by the fragment's true distance from the eye (terrain.frag).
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
    float shininess = gl_FrontMaterial.shininess;
    vec3 specularColor = getSpecularColor().xyz;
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

#if @normalMap && @sceneDither
    // OT3-1104, as in terrain.frag. The blend takes it by the group's weight, so over all groups it adds up to one.
    gl_FragData[0].rgb += omw_dither(gl_FragCoord.xy);
#endif

#if !@disableNormals && @writeNormals
    gl_FragData[1].xyz = viewNormal * 0.5 + 0.5;
#endif

    applyShadowDebugOverlay();
}
