#version 120

#include "lib/core/vertex.h.glsl"

#include "lib/sky/passes.glsl"

uniform int pass;
#if @useGLES
uniform mat4 osg_ViewMatrix;
#endif

varying vec4 passColor;
varying vec2 diffuseMapUV;
varying vec3 passSkyLook; // OT3-1209: from the eye, in view space
varying vec3 passSkyDir; // OT3-2068: the star field's direction, in the dome's own space

void main()
{
    gl_Position = modelToClip(gl_Vertex);
    passColor = gl_Color;
    passSkyDir = gl_Vertex.xyz;
    passSkyLook = modelToView(gl_Vertex).xyz;
#if @useGLES
    // OT3-1209 (lib/sky/horizon.glsl): the original's dome ends 3.6 degrees above the horizon and leaves the rest to the
    // clear colour, which is one colour all round. Its lower rim goes down to 28 degrees below, behind land and sea.
    if (gl_Fog.density != 0.0 && pass == PASS_ATMOSPHERE && gl_Color.a < 0.5)
    {
        vec3 up = (osg_ViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz * sign(gl_Fog.density);
        passSkyLook -= up * (0.6 * length(passSkyLook));
        gl_Position = viewToClip(vec4(passSkyLook, 1.0));
    }
#endif

    if (pass == PASS_CLOUDS)
        diffuseMapUV = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;
    else
        diffuseMapUV = gl_MultiTexCoord0.xy;
}
