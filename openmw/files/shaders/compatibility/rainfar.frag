// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

// OT3-1228: see rainfar.vert. No picture: a streak is a rule.

#include "lib/particle/occlusion.glsl"
#include "lib/sky/horizon.glsl"

uniform sampler2D orthoDepthMap;
uniform mat4 osg_ViewMatrixInverse;
uniform vec4 farRainLook; // the colour of the air, and how strong the rain is
uniform vec2 farRainFall; // how far it has fallen, and how far north it drifts for each unit it falls

varying vec4 farRing;
varying vec3 orthoDepthMapCoord;
varying vec3 farLook;

const float FAR_COLUMNS = 442.0;  // round a ring: one in 13 units at 900, in 36 at 2,500
const float FAR_ROW = 0.12;       // the height of a cell, in radii
const float FAR_ROWS = 512.0;     // then they repeat
const float FAR_WIDE = 0.08;      // half a streak's width, in columns
const float FAR_LONG = 0.35;      // its length, in rows

float farRainRoll(float column, float row, float which)
{
    vec3 p = fract(vec3(column + 7.0, row + 3.0, which) * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
}

// How much of a streak is at a point given in cells. pixel: the width of one there; a streak is never thinner, but fainter.
float farRainStreak(vec2 at, float pixel)
{
    float column = mod(floor(at.x), FAR_COLUMNS);
    float down = at.y + farRainRoll(column, 0.0, 41.0) * FAR_ROWS;
    float row = mod(floor(down), FAR_ROWS);
    float wide = clamp(pixel, FAR_WIDE, 0.3);
    float across = 1.0 - smoothstep(0.0, wide, abs(fract(at.x) - 0.3 - 0.4 * farRainRoll(column, row, 0.0)));
    float along = fract(down) - (1.0 - FAR_LONG) * farRainRoll(column, row, 19.0);
    float ends = smoothstep(0.0, 0.3 * FAR_LONG, along) * (1.0 - smoothstep(0.7 * FAR_LONG, FAR_LONG, along));
    return across * ends * FAR_WIDE / wide;
}

// The point of a ring in cells. It falls, and drifts north: seen on the east and the west of a ring, not on the north and the south.
vec2 farRainCell(vec4 ring, float worldHeight, float fallen, float drift)
{
    float unitsRound = 6.2831853 * ring.y / FAR_COLUMNS, row = FAR_ROW * ring.y;
    return vec2(ring.x * FAR_COLUMNS + ring.z * drift * ring.w / unitsRound, mod(worldHeight / row, FAR_ROWS) + mod(fallen / row, FAR_ROWS));
}

void main()
{
    vec2 at = farRainCell(farRing, osg_ViewMatrixInverse[3].z + farRing.z, farRainFall.x, farRainFall.y);
    float pixel = fwidth(farRing.x * FAR_COLUMNS);
    float roof = texture2D(orthoDepthMap, orthoDepthMapCoord.xy * 0.5 + 0.5).r;

    // Not under a roof, as far as the map goes: the first ring lies in it, the second beyond.
    if (max(abs(orthoDepthMapCoord.x), abs(orthoDepthMapCoord.y)) < 1.0)
        applyOcclusionDiscard(orthoDepthMapCoord, roof);

    float ends = 1.0 - smoothstep(0.8, 1.4, abs(farRing.z) / farRing.y); // no rim when one looks up or down
    float streak = farRainLook.a * ends * farRainStreak(at, pixel);
    vec3 air = farRainLook.rgb;
#if @useGLES
    if (gl_Fog.density != 0.0 && streak > 0.0) // OT3-1209, ?skycurve=1: the colour of the sky in that direction
        air = airAlong(farLook, osg_ViewMatrixInverse);
#endif
    gl_FragData[0] = vec4(air, streak);
}
