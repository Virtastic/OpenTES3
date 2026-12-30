#ifndef LIB_LIGHT_PBRLITE
#define LIB_LIGHT_PBRLITE

// OT3-1181/1199/1208/1216/1227/1243/1261/1290: PBR-lite, the per-surface part (the per-light part is
// lib/light/pbrlite_brdf.glsl, called from doLightingPbr). Uniforms: the material class of the
// diffuse texture (materials.yaml, set by the shader visitor; the root carries the default) and the
// frame state (RenderingManager::updatePbrLite). Line for line components/sceneutil/pbrmath.hpp.

uniform vec4 matF0;         // f0 rgb, glass (0/1)
uniform vec4 matParams;     // roughness (grit floor, painted bump in), metal, painted scale, wet (0/1)
// Guard: pbrlite_brdf.glsl reads it too, and on the web both end in one merged shader.
#ifndef OMW_PBR_STATE
#define OMW_PBR_STATE
uniform vec4 pbrState;      // ambient specular on (above 0) and dull edges (pbrDullEdge), wetness 0..1, glass light-through on, dry under roofs on (OT3-1238) and the ground under trees mirrors no sky (pbrOpenSky)
#endif
uniform vec3 pbrEnvSky;     // OT3-1208 hemisphere: sky, horizon, ground
uniform vec3 pbrEnvHorizon;
uniform vec3 pbrEnvGround;

const float PBR_SPEC_AA_MAX = 0.18;
const float PBR_WET_ROUGHNESS = 0.15;
const float PBR_WET_DARKEN = 0.25;
const float PBR_GLASS_TRANSMIT = 0.6;

// OT3-1216: how wet this pixel reads: the world's wetness where the class wets and it faces up.
float pbrWetness(vec3 viewNormal, vec3 upView)
{
    return pbrState.y * matParams.w * smoothstep(0.3, 0.9, dot(viewNormal, upView));
}

// OT3-1227 G1: geometric specular AA (Kaplanyan and Hill 2016): alpha^2 widened by the normal's
// screen-space change. Called once per pixel, in uniform control flow (WGSL derivatives).
float pbrAlpha(float roughness, vec3 viewNormal)
{
    vec3 dndx = dFdx(viewNormal);
    vec3 dndy = dFdy(viewNormal);
    float alpha = roughness * roughness;
    float a2 = alpha * alpha + min(2.0 * 0.25 * (dot(dndx, dndx) + dot(dndy, dndy)), PBR_SPEC_AA_MAX);
    return sqrt(min(a2, 1.0));
}

// OT3-1261 M1: a metal's highlight takes the albedo's chroma at the class's brightness.
vec3 pbrF0(vec3 albedo)
{
    float luma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
    vec3 tinted = min(matF0.x * albedo / max(luma, 0.05), vec3(1.0));
    return mix(matF0.xyz, tinted, step(0.001, matParams.y));
}

// OT3-1278 (?wetshade=1): under a tree the ground mirrors the crown, not the open sky: its sky highlight, strong when wet,
// takes the share of the sky the painted shade leaves open (lib/material/treeshade.glsl; 1 everywhere without ?treeshade).
// The fourth number of pbrState: -1 or 2 = on. 0 and 1 are without, for OT3-1238 (?dryroof) asks it for more than 0.
float pbrOpenSky(float skyShare)
{
    return pbrState.w < 0.0 || pbrState.w > 1.5 ? skyShare : 1.0;
}

// OT3-1208: Karis' analytic environment BRDF for mobile.
vec3 pbrEnvBRDF(vec3 f0, float roughness, float NdotV)
{
    vec4 r = roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
    float a004 = min(r.x * r.x, exp2(-9.28 * NdotV)) * r.x + r.y;
    vec2 AB = vec2(-1.04, 1.04) * a004 + r.zw;
    return f0 * AB.x + AB.y;
}

// OT3-1208: the sky/horizon/ground hemisphere the surface reflects, by the reflection's world up.
vec3 pbrAmbientSpecular(vec3 viewDir, vec3 viewNormal, vec3 upView, vec3 f0, float roughness)
{
    vec3 R = reflect(viewDir, viewNormal);
    float Rz = dot(R, upView);
    vec3 env = mix(pbrEnvGround, mix(pbrEnvHorizon, pbrEnvSky, clamp(2.0 * Rz, 0.0, 1.0)), smoothstep(-0.3, 0.0, Rz));
    float NdotV = max(dot(viewNormal, -viewDir), 1e-4);
    return pbrEnvBRDF(f0, roughness, NdotV) * env * (1.0 - roughness);
}

#endif
