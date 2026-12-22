#version 120

#include "lib/core/vertex.h.glsl"

#include "lib/sky/passes.glsl"

uniform int pass;

varying vec4 passColor;
varying vec2 diffuseMapUV;
varying vec3 passSkyDir; // OT3-2068: the star field's direction, in the dome's own space

void main()
{
    gl_Position = modelToClip(gl_Vertex);
    passColor = gl_Color;
    passSkyDir = gl_Vertex.xyz;

    if (pass == PASS_CLOUDS)
        diffuseMapUV = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;
    else
        diffuseMapUV = gl_MultiTexCoord0.xy;
}
