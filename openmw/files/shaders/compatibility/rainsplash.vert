// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

// OT3-1256: the crowns of drops that break on the ground (sky.cpp createRainSplashes). Every crown is the game's own, meshes/rainsplash.nif;
// where it stands is found here, in the map of what lies open to the sky (precipitationocclusion.cpp). Drawn from the eye, as the rain is.

#include "lib/core/vertex.h.glsl"

// a vertex shader reads a texture with low precision unless told otherwise
#if @useGLES
uniform highp sampler2D orthoDepthMap;
#else
uniform sampler2D orthoDepthMap;
#endif
uniform mat4 depthSpaceMatrix;
uniform mat4 osg_ViewMatrixInverse;
uniform float osg_SimulationTime;
uniform float splashWater; // the height of the water, which has rings of its own
uniform float splashAlpha;

varying vec2 diffuseMapUV;
varying float passAlpha;

const float SPLASH_LIFE = 0.25;   // seconds
const float SPLASH_REACH = 290.0; // units to each side; the rain falls within 300, and the map ends just beyond

float splashRoll(vec3 p)
{
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
}

// Where from the eye a splash stands. Its place in the world does not move with the eye: what is left behind comes in on the other side.
vec2 splashPlace(vec2 roll, vec2 eye)
{
    return (fract(roll - eye / (2.0 * SPLASH_REACH)) - 0.5) * 2.0 * SPLASH_REACH;
}

// How far above the eye the ground is: the map looks straight down, so its depth goes evenly with the height.
float splashHeight(float mapDepth, float eyeDepth, float depthPerUnit)
{
    return (mapDepth - eyeDepth) / depthPerUnit;
}

// How much of it is seen: not far off, not on what is above the eye, whose top nobody sees, and not on water.
float splashSeen(vec2 place, float height, float overWater)
{
    return (height < -2.0 && overWater > 1.0) ? 1.0 - smoothstep(0.7 * SPLASH_REACH, SPLASH_REACH, length(place)) : 0.0;
}

void main()
{
    float seed = gl_MultiTexCoord0.z;
    float clock = osg_SimulationTime / SPLASH_LIFE + fract(seed * 0.618034);
    float age = fract(clock);
    vec3 key = vec3(seed + 7.0, mod(floor(clock), 1024.0) + 3.0, 0.0);
    vec2 roll = vec2(splashRoll(key), splashRoll(key + vec3(0.0, 0.0, 19.0)));

    vec3 eye = osg_ViewMatrixInverse[3].xyz;
    vec2 place = splashPlace(roll, eye.xy);
    vec3 inMap = (depthSpaceMatrix * vec4(eye.xy + place, eye.z, 1.0)).xyz;
    float mapDepth = texture2DLod(orthoDepthMap, inMap.xy * 0.5 + 0.5, 0.0).r;
#if !@reverseZ
    mapDepth = mapDepth * 2.0 - 1.0;
#endif
    float height = splashHeight(mapDepth, inMap.z, depthSpaceMatrix[2][2]);

    float seen = max(abs(inMap.x), abs(inMap.y)) < 1.0 ? splashSeen(place, height, eye.z + height - splashWater) : 0.0;
    passAlpha = splashAlpha * seen * (1.0 - age * age);
    diffuseMapUV = gl_MultiTexCoord0.xy;

    // It opens fast, goes up and falls back. One not seen has no size.
    float turned = splashRoll(key + vec3(0.0, 0.0, 41.0)) * 6.2831853;
    float size = seen > 0.0 ? 0.7 + 0.6 * roll.x : 0.0;
    vec2 out2 = vec2(gl_Vertex.x * cos(turned) - gl_Vertex.y * sin(turned), gl_Vertex.x * sin(turned) + gl_Vertex.y * cos(turned));
    vec3 crown = vec3(out2 * (0.35 + 0.65 * sqrt(age)), gl_Vertex.z * 4.0 * age * (1.0 - age)) * size;
    gl_Position = modelToClip(vec4(vec3(place, height) + crown, 1.0));
}
