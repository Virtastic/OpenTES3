// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#version 120

uniform sampler2D imageIn;

#define MAX_POSITIONS 100
uniform vec4 positions[MAX_POSITIONS]; // xy, radius, strength (OT3-1196)
uniform int positionCount;

uniform float osg_SimulationTime;
uniform vec2 offset;
// OT3-1174: 1 on the first step after the map slept: write zeros (the offset is off the map and
// edge clamping would read the border texels back).
uniform int rippleReset;

#include "lib/water/ripples.glsl"

void main()
{
    vec2 uv = (gl_FragCoord.xy + offset) / @rippleMapSize;

    vec4 color = rippleReset != 0 ? vec4(0.0) : texture2D(imageIn, uv);
    float wavesizeMultiplier = getTemporalWaveSizeMultiplier(osg_SimulationTime);
    for (int i = 0; i < positionCount; ++i)
    {
        float wavesize = wavesizeMultiplier * positions[i].z;
        float displace = clamp(0.2 * abs(length((positions[i].xy + offset) - gl_FragCoord.xy) / wavesize - 1.0) + 0.8, 0.0, 1.0);
        color.rg = mix(vec2(-positions[i].w), color.rg, displace);
    }

    gl_FragColor = color;
}
