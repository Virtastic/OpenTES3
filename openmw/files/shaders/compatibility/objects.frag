// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

#pragma import_defines(FORCE_OPAQUE, DISTORTION)

#if @useGPUShader4
    #extension GL_EXT_gpu_shader4: require
#endif

#if @diffuseMap
uniform sampler2D diffuseMap;
varying vec2 diffuseMapUV;
#endif

#if @darkMap
uniform sampler2D darkMap;
varying vec2 darkMapUV;
#endif

#if @detailMap
uniform sampler2D detailMap;
varying vec2 detailMapUV;
#endif

#if @decalMap
uniform sampler2D decalMap;
varying vec2 decalMapUV;
#endif

#if @emissiveMap
uniform sampler2D emissiveMap;
varying vec2 emissiveMapUV;
#endif

#if @normalMap
uniform sampler2D normalMap;
varying vec2 normalMapUV;
#endif

#if @envMap || @glowMap
varying vec2 envMapUV;
#endif

#if @envMap
uniform sampler2D envMap;
uniform vec4 envMapColor;
#endif

#if @glowMap
// OT3-1170 (G1): the enchantment glow (SceneUtil::addEnchantedGlow), its own slot: added after
// lighting, an emission, so enchanted loot shimmers in a dark tomb and a NIF's own env-map shine
// (envMap) keeps its texture and colour.
uniform sampler2D glowMap;
uniform vec4 glowMapColor;
#endif

#if @specularMap
uniform sampler2D specularMap;
varying vec2 specularMapUV;
#endif

#if @bumpMap
uniform sampler2D bumpMap;
varying vec2 bumpMapUV;
uniform vec2 envMapLumaBias;
uniform mat2 bumpMapMatrix;
#endif

#if @glossMap
uniform sampler2D glossMap;
varying vec2 glossMapUV;
#endif

uniform vec2 screenRes;
uniform float near;
uniform float far;
uniform float alphaRef;
uniform float distortionStrength;
uniform float flameBreath; // OT3-1240: how much brighter (above 0) or darker a flame is just now, with its lamp (SceneUtil::addLight)
uniform vec3 windowGlow; // OT3-1245: x how brightly the lamp behind this pane burns now (0: none), y and z the pane's floor and gain
uniform float selfGrain; // OT3-2213: 1 = an even material (ShaderVisitor), 0 at the scene root
uniform float whiteWater; // OT3-1264: 1 = the sheet of a waterfall (ShaderVisitor), 0 at the scene root

#define PER_PIXEL_LIGHTING (@normalMap || @specularMap || @forcePPL)

#if !PER_PIXEL_LIGHTING
centroid varying vec3 shadedLighting;
centroid varying vec3 shadedSpecular;
centroid varying vec3 passLighting;
centroid varying vec3 passSpecular;
#else
uniform float emissiveMult;
uniform float specStrength;
#endif
#include "lib/light/clamp.glsl"
varying vec3 passViewPos;
varying vec3 passNormal;
#if @normalMap || @diffuseParallax
varying vec4 passTangent;
#endif
#if @useGLES
varying float passClipDist; // water reflection/refraction clip (see objects.vert)
#endif

#if @additiveBlending
#define ADDITIVE_BLENDING
#endif

// OT3-1213, OT3-1262 (?flameglow=1): fire and spells brighter than white under the display curve. More light alone would only be
// whiter: a flame is many sprites on one another, and the curve lets what is far above white fade to white. So each sprite
// also keeps more of its own hue, the root of its darker channels over the brightest: the heart yellow, the rim orange.
// webDayCap says which (SceneUtil::WebClamps): 3 a spell effect, what it adds to the picture alone; from 4 on a flame, 3 plus its gain.
vec3 glowPaint(vec3 paint)
{
#ifdef ADDITIVE_BLENDING
    if (webDayCap < 2.5)
#else
    if (webDayCap < 3.5)
#endif
        return paint;
    float most = max(max(paint.r, paint.g), max(paint.b, 0.0001));
    float gain = webDayCap > 3.5 ? webDayCap - 3.0 : 1.3;
    return paint * sqrt(max(paint, vec3(0.0)) / most) * gain;
}

#include "lib/core/fragment.h.glsl"

// OT3-1199: PBR-lite is per-pixel only (the web forces per-pixel lighting).
#define PBR_LITE (@pbrLite && PER_PIXEL_LIGHTING)
#if PBR_LITE
#include "lib/light/pbrlite.glsl"
varying vec3 passPbrUp; // world up in view space (objects.vert)
#endif
// OT3-1065 C1 (r2): actor skin (NPC race body parts and heads, flesh creatures; per-pixel only).
// A uniform branch on skinAmount, never a define: [Shaders] actor skin off leaves it 0 on every draw.
#if PER_PIXEL_LIGHTING
uniform float skinAmount; // 0 = not skin (scene root default), 1 = NPC skin, 0.6 = flesh creature
const float SKIN_WRAP = 0.18;              // light carried past the terminator (wrap/subsurface stand-in)
const vec3 SKIN_SCATTER = vec3(1.0, 0.82, 0.72); // the wrapped light comes back warm
const float SKIN_RIM = 0.30;               // faint grazing rim from the ambient + key light
#endif
#include "lib/material/parallax.glsl"
#include "lib/material/alpha.glsl"
#include "lib/material/grain.glsl"
#include "lib/material/ghost.glsl"
#include "lib/material/whitewater.glsl"
#include "lib/util/distortion.glsl"
#include "lib/util/dither.glsl"

#include "fog.glsl"
#if PBR_LITE && @dryRoofs
#include "lib/material/wet.glsl"
#endif
#include "vertexcolors.glsl"
#include "shadows_fragment.glsl"
#include "compatibility/normals.glsl"

#if @softParticles
#include "lib/particle/soft.glsl"

uniform float particleSize;
uniform bool particleFade;
uniform float softFalloffDepth;
#endif

#if @particleOcclusion
#include "lib/particle/occlusion.glsl"
uniform sampler2D orthoDepthMap;
varying vec3 orthoDepthMapCoord;
#endif

// OT3-1245: what of the lamp in the room comes through a window, by the pane's own picture: amber glass, painted nearly black, glows
// all over (a floor), leading stays dark, and of woven reed the holes shine (a negative gain).
vec3 lampBehind(vec3 pane)
{
    return vec3(1.0, 0.64, 0.31) * windowGlow.x * clamp(windowGlow.y + windowGlow.z * dot(pane, vec3(0.3, 0.59, 0.11)), 0.0, 1.0);
}

void main()
{
#if @useGLES
    if (passClipDist < 0.0)
        discard;
#endif
#if @particleOcclusion
    applyOcclusionDiscard(orthoDepthMapCoord, texture2D(orthoDepthMap, orthoDepthMapCoord.xy * 0.5 + 0.5).r);
#endif

    // only offset diffuse and normal maps for now, other textures are more likely to be using a completely different UV set
    vec2 offset = vec2(0.0);

#if @parallax || @diffuseParallax
#if @parallax
    float height = texture2D(normalMap, normalMapUV).a;
#else
    float height = texture2D(diffuseMap, diffuseMapUV).a;
#endif
    offset = getParallaxOffset(transpose(normalToViewMatrix) * normalize(-passViewPos), height);
#endif

vec2 screenCoords = gl_FragCoord.xy / screenRes;

#if @diffuseMap
    gl_FragData[0] = texture2D(diffuseMap, diffuseMapUV + offset);

#if defined(DISTORTION) && DISTORTION
    gl_FragData[0].a *= getDiffuseColor().a;
    gl_FragData[0] = applyDistortion(gl_FragData[0], distortionStrength, gl_FragCoord.z, sampleOpaqueDepthTex(screenCoords / @distorionRTRatio).x);
    return;
#endif

    vec3 windowLight = windowGlow.x > 0.0 ? lampBehind(gl_FragData[0].xyz) : vec3(0.0);

    gl_FragData[0].xyz *= selfGrainScale(diffuseMap, diffuseMapUV + offset, dFdx(diffuseMapUV), dFdy(diffuseMapUV), selfGrain);

#if @diffuseParallax
    gl_FragData[0].a = 1.0;
#else
    gl_FragData[0].a *= coveragePreservingAlphaScale(diffuseMap, diffuseMapUV + offset);
#endif
#else
    gl_FragData[0] = vec4(1.0);
#endif

    vec4 diffuseColor = getDiffuseColor();
    gl_FragData[0].a *= diffuseColor.a;

#if @darkMap
    gl_FragData[0] *= texture2D(darkMap, darkMapUV);
    gl_FragData[0].a *= coveragePreservingAlphaScale(darkMap, darkMapUV);
#endif

    gl_FragData[0].a = alphaTest(gl_FragData[0].a, alphaRef);

    // OT3-2475: a ghost's depth, before its colours. No colour is written.
    if (ghostLook.x < 0.0)
    {
        if (gl_FragData[0].a < GHOST_DEPTH_CUT)
            discard;
        return;
    }

#if @normalMap
    vec4 normalTex = texture2D(normalMap, normalMapUV + offset);
    vec3 normal = normalTex.xyz * 2.0 - 1.0;
#if @reconstructNormalZ
    normal.z = sqrt(1.0 - dot(normal.xy, normal.xy));
#endif
    vec3 viewNormal = normalToView(normal);
#else
    vec3 viewNormal = normalize(gl_NormalMatrix * passNormal);
#endif

    vec3 viewVec = normalize(passViewPos);

#if @detailMap
    gl_FragData[0].xyz *= texture2D(detailMap, detailMapUV).xyz * 2.0;
#endif

#if @decalMap
    vec4 decalTex = texture2D(decalMap, decalMapUV);
    gl_FragData[0].xyz = mix(gl_FragData[0].xyz, decalTex.xyz, decalTex.a * diffuseColor.a);
#endif

#if @envMap

    vec2 envTexCoordGen = envMapUV;
    float envLuma = 1.0;

#if @normalMap
    // if using normal map + env map, take advantage of per-pixel normals for envTexCoordGen
    vec3 r = reflect( viewVec, viewNormal );
    float m = 2.0 * sqrt( r.x*r.x + r.y*r.y + (r.z+1.0)*(r.z+1.0) );
    envTexCoordGen = vec2(r.x/m + 0.5, r.y/m + 0.5);
#endif

#if @bumpMap
    vec4 bumpTex = texture2D(bumpMap, bumpMapUV);
    envTexCoordGen += bumpTex.rg * bumpMapMatrix;
    envLuma = clamp(bumpTex.b * envMapLumaBias.x + envMapLumaBias.y, 0.0, 1.0);
#endif

    vec3 envEffect = texture2D(envMap, envTexCoordGen).xyz * envMapColor.xyz * envLuma;

#if @glossMap
    envEffect *= texture2D(glossMap, glossMapUV).xyz;
#endif

#if @preLightEnv
    gl_FragData[0].xyz += envEffect;
#endif

#endif

    // OT3-1042: the shadow fade is by the fragment's true distance from the eye, not its view depth:
    // by depth, turning in place swept the fade line across the ground (a spot at the screen edge sits
    // ~1.4x nearer in depth than in the centre), so shadows came and went with no one moving.
    float shadowing = unshadowedLightRatio(length(passViewPos));
    vec3 lighting, specular;
#if !PER_PIXEL_LIGHTING
    lighting = mix(shadedLighting, passLighting, shadowing);
    specular = mix(shadedSpecular, passSpecular, shadowing);
#elif PBR_LITE
    // ---- OT3-1199 PBR-lite (begin): lib/light/pbrlite.glsl, doLightingPbr ------------------------
    vec3 pbrUp = worldUp(passPbrUp); // OT3-3579: rain wets the ground in the mirrored picture too, not the undersides
#if @diffuseMap
    // OT3-1264: the streaks of falling water catch the light; its glow is in doLightingPbr.
    vec2 whiteStep = fwidth(diffuseMapUV);
    if (whiteWater > 0.0)
        viewNormal = whiteWaterNormal(diffuseMap, diffuseMapUV + offset, whiteStep, viewNormal, pbrUp, whiteWater);
#endif
    float pbrRough = matParams.x;
#if @specularMap
    // A _spec map (real, or OT3-1157's generated gloss map) gives the roughness: alpha is shininess / 255.
    pbrRough = pow(2.0 / (texture2D(specularMap, specularMapUV).a * 255.0 + 2.0), 0.25);
#endif
    // OT3-1216: wet, up-facing surfaces darken and smooth.
    float pbrWet = pbrWetness(viewNormal, pbrUp);
#if @dryRoofs
    // OT3-1238: not under a roof.
    if (min(pbrWet, pbrState.w) > 0.0)
        pbrWet *= wetOpenSky((osg_ViewMatrixInverse * vec4(passViewPos, 1.0)).xyz, length(passViewPos));
#endif
    gl_FragData[0].xyz *= 1.0 - PBR_WET_DARKEN * pbrWet;
    pbrRough = mix(pbrRough, PBR_WET_ROUGHNESS, pbrWet);
    float pbrA = pbrAlpha(pbrRough, viewNormal);
    vec3 pbrF0v = pbrF0(gl_FragData[0].xyz);
    vec3 diffuseLight, ambientLight, specularLight, glassLight;
    doLightingPbr(gl_FragCoord.xy, passViewPos, viewNormal, pbrF0v, pbrA, matParams.z, matF0.w * pbrState.z, shadowing,
        diffuseLight, ambientLight, specularLight, glassLight);
    // OT3-1261 M1: a metal keeps 1 - 0.5 * metal of its direct diffuse. OT3-1243 G2: light through glass.
    lighting = diffuseColor.xyz * (diffuseLight * (1.0 - 0.5 * matParams.y) + glassLight * PBR_GLASS_TRANSMIT)
        + getAmbientColor().xyz * ambientLight + getEmissionColor().xyz * emissiveMult;
    specular = specularLight * specStrength;
#if !@envMap
    // OT3-1208: the sky/horizon/ground reflection (high tier). A NIF sphere map keeps its own (M3).
    if (pbrState.x > 0.0)
        specular += pbrAmbientSpecular(viewVec, viewNormal, pbrUp, pbrF0v, pbrRough) * matParams.z;
#endif
    clampLighting(lighting);
    // ---- OT3-1199 PBR-lite (end) ----------------------------------------------------------------
#else
#if @specularMap
    vec4 specTex = texture2D(specularMap, specularMapUV);
    float shininess = specTex.a * 255.0;
    vec3 specularColor = specTex.xyz;
#else
    float shininess = gl_FrontMaterial.shininess;
    vec3 specularColor = getSpecularColor().xyz;
#endif
    vec3 diffuseLight, ambientLight, specularLight;

    doLighting(gl_FragCoord.xy, passViewPos, viewNormal, shininess, shadowing, diffuseLight, ambientLight, specularLight);

    lighting = diffuseColor.xyz * diffuseLight + getAmbientColor().xyz * ambientLight + getEmissionColor().xyz * emissiveMult;
    specular = specularColor * specularLight * specStrength;
    clampLighting(lighting);
#endif

#if PER_PIXEL_LIGHTING
    // OT3-1065 C1: approximate wrap diffuse on the summed light (doLighting returns the sum, so this
    // lifts the shadowed side by a warm share of what reaches the part) plus a faint rim at grazing
    // angles. Uniform branch: everything that is not actor skin keeps skinAmount 0 and skips it.
    if (skinAmount > 0.0)
    {
        vec3 skinLit = diffuseColor.xyz * diffuseLight + getAmbientColor().xyz * ambientLight;
        float skinNdotV = clamp(dot(viewNormal, normalize(-passViewPos)), 0.0, 1.0);
        float skinRim = pow(1.0 - skinNdotV, 3.0);
        lighting += skinAmount * skinLit * (SKIN_WRAP * SKIN_SCATTER * (1.0 - 0.5 * skinNdotV) + SKIN_RIM * skinRim);
        clampLighting(lighting);
    }
    lighting = snowLight(gl_FragData[0].xyz, lighting); // OT3-1317
#endif
    gl_FragData[0].xyz = gl_FragData[0].xyz * lighting + specular;
    gl_FragData[0].xyz = glowPaint(gl_FragData[0].xyz); // OT3-1213
    gl_FragData[0].xyz *= 1.0 + flameBreath;

#if @envMap && !@preLightEnv
    gl_FragData[0].xyz += envEffect;
#endif

#if @emissiveMap
    gl_FragData[0].xyz += texture2D(emissiveMap, emissiveMapUV).xyz;
#endif

#if @glowMap
    vec2 glowTexCoordGen = envMapUV;
#if @normalMap
    // per-pixel normals, as the env map takes them
    vec3 gr = reflect(viewVec, viewNormal);
    float gm = 2.0 * sqrt(gr.x * gr.x + gr.y * gr.y + (gr.z + 1.0) * (gr.z + 1.0));
    glowTexCoordGen = vec2(gr.x / gm + 0.5, gr.y / gm + 0.5);
#endif
    gl_FragData[0].xyz += texture2D(glowMap, glowTexCoordGen).xyz * glowMapColor.xyz;
#endif

#if @diffuseMap
    gl_FragData[0].xyz += windowLight;
#endif

    // OT3-2475: by the mesh's own normal, not the texture's: the outline of the body, not of its folds.
    if (ghostLook.x > 0.0)
        gl_FragData[0] = ghostShade(gl_FragData[0], min(abs(dot(normalize(gl_NormalMatrix * passNormal), viewVec)), 1.0), ghostLook);

    gl_FragData[0] = applyFogAtPos(gl_FragData[0], passViewPos, far);

#if @sceneDither
    // OT3-1104: half an 8-bit step of screen-fixed noise before the 8-bit scene write (lib/util/dither.glsl).
    gl_FragData[0].rgb += omw_dither(gl_FragCoord.xy);
#endif

#if !defined(FORCE_OPAQUE) && @softParticles
    gl_FragData[0].a *= calcSoftParticleFade(
        viewVec,
        passViewPos,
        viewNormal,
        near,
        far,
        sampleOpaqueDepthTex(screenCoords).x,
        particleSize,
        particleFade,
        softFalloffDepth
    );
#endif

#if defined(FORCE_OPAQUE) && FORCE_OPAQUE
    // having testing & blending isn't enough - we need to write an opaque pixel to be opaque
    gl_FragData[0].a = 1.0;
#endif

#if !defined(FORCE_OPAQUE) && !@disableNormals
    gl_FragData[1].xyz = viewNormal * 0.5 + 0.5;
#endif

    applyShadowDebugOverlay();
}
