// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
// OT3-1073 (web): up to four terrain texture layers in one pass (terrain/material.cpp
// createGroupedPasses). terrain.frag draws one layer a pass, lit, fogged and blended by its
// blendmap: SRC_ALPHA, ZERO for the first layer and SRC_ALPHA, ONE after, so the framebuffer sums
// w_i * lit(tex_i). Here the group's layers are summed first, rgb = sum(w_i * tex_i) / W with
// alpha = W (W = sum of the group's w_i), and lit and fogged once: the same blend then adds
// W * lit(sum / W) = sum(w_i * lit(tex_i)), as lighting, specular and fog are linear in the
// colour. A chunk with a normal, specular or parallax map keeps terrain.frag.
#version 120

#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

varying vec2 uv;

uniform sampler2D diffuseMap;
uniform sampler2D blendMap;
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

#include "fog.glsl"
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
    vec2 uvStep = fwidth(adjustedUV);

    float weight = texture2D(blendMap, blendMapUV).a;
    vec3 layers = texture2D(diffuseMap, adjustedUV).xyz * weight * selfGrainScale(diffuseMap, adjustedUV, uvStep, weight > 0.0 ? layerGrain.x : 0.0);
    float coverage = weight;
#if @layerCount > 1
    weight = texture2D(blendMap1, blendMapUV).a;
    layers += texture2D(diffuseMap1, adjustedUV).xyz * weight * selfGrainScale(diffuseMap1, adjustedUV, uvStep, weight > 0.0 ? layerGrain.y : 0.0);
    coverage += weight;
#endif
#if @layerCount > 2
    weight = texture2D(blendMap2, blendMapUV).a;
    layers += texture2D(diffuseMap2, adjustedUV).xyz * weight * selfGrainScale(diffuseMap2, adjustedUV, uvStep, weight > 0.0 ? layerGrain.z : 0.0);
    coverage += weight;
#endif
#if @layerCount > 3
    weight = texture2D(blendMap3, blendMapUV).a;
    layers += texture2D(diffuseMap3, adjustedUV).xyz * weight * selfGrainScale(diffuseMap3, adjustedUV, uvStep, weight > 0.0 ? layerGrain.w : 0.0);
    coverage += weight;
#endif
    // Where none of the group's layers lies (coverage 0) the colour is never seen (alpha 0 blends
    // nothing in), but it must not be a NaN: 0 * NaN is NaN in the blend.
    gl_FragData[0] = vec4(layers / max(coverage, 0.00001), coverage);

    vec4 diffuseColor = getDiffuseColor();
    gl_FragData[0].a *= diffuseColor.a;

    vec3 viewNormal = normalize(gl_NormalMatrix * passNormal);

    // OT3-1042: the shadow fade by the fragment's true distance from the eye (terrain.frag).
    float shadowing = unshadowedLightRatio(euclideanDepth);
    vec3 lighting, specular;
#if !PER_PIXEL_LIGHTING
    lighting = mix(shadedLighting, passLighting, shadowing);
    specular = mix(shadedSpecular, passSpecular, shadowing);
#elif PBR_LITE
    // ---- OT3-1199 PBR-lite (begin): lib/light/pbrlite.glsl, doLightingPbr ------------------------
    float pbrWet = pbrWetness(viewNormal, passPbrUp);
    gl_FragData[0].xyz *= 1.0 - PBR_WET_DARKEN * pbrWet;
    float pbrRough = mix(matParams.x, PBR_WET_ROUGHNESS, pbrWet);
    float pbrA = pbrAlpha(pbrRough, viewNormal);
    vec3 pbrF0v = matF0.xyz;
    vec3 diffuseLight, ambientLight, specularLight, glassLight;
    doLightingPbr(gl_FragCoord.xy, passViewPos, viewNormal, pbrF0v, pbrA, 1.0, 0.0, shadowing,
        diffuseLight, ambientLight, specularLight, glassLight);
    lighting = diffuseColor.xyz * diffuseLight + getAmbientColor().xyz * ambientLight + getEmissionColor().xyz;
    specular = specularLight;
    if (pbrState.x > 0.0)
        specular += pbrAmbientSpecular(normalize(passViewPos), viewNormal, passPbrUp, pbrF0v, pbrRough);
    clampLighting(lighting);
    // ---- OT3-1199 PBR-lite (end) ----------------------------------------------------------------
#else
    float shininess = gl_FrontMaterial.shininess;
    vec3 specularColor = getSpecularColor().xyz;
    vec3 diffuseLight, ambientLight, specularLight;
    doLighting(gl_FragCoord.xy, passViewPos, viewNormal, shininess, shadowing, diffuseLight, ambientLight, specularLight);
    lighting = diffuseColor.xyz * diffuseLight + getAmbientColor().xyz * ambientLight + getEmissionColor().xyz;
    specular = specularColor * specularLight;
    clampLighting(lighting);
#endif

    gl_FragData[0].xyz = gl_FragData[0].xyz * lighting + specular;

    gl_FragData[0] = applyFogAtDistView(gl_FragData[0], euclideanDepth, linearDepth, far, passViewPos);

#if !@disableNormals && @writeNormals
    gl_FragData[1].xyz = viewNormal * 0.5 + 0.5;
#endif

    applyShadowDebugOverlay();
}
