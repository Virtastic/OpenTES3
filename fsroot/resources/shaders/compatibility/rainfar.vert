#version 120

// OT3-1228: rain beyond the drops, which end 300 units from the eye (sky.cpp createFarRain): two rings of streaks round the eye.

#include "lib/core/vertex.h.glsl"

uniform mat4 depthSpaceMatrix;
uniform mat4 osg_ViewMatrixInverse;

varying vec4 farRing; // how far round (0 to 1), its radius, the height from the eye, and how far east on it (-1 to 1)
varying vec3 orthoDepthMapCoord;
varying vec3 farLook; // from the eye, in view space

void main()
{
    gl_Position = modelToClip(gl_Vertex);
    farLook = modelToView(gl_Vertex).xyz;
    farRing = vec4(gl_MultiTexCoord0.xy, gl_Vertex.z, gl_Vertex.x / gl_MultiTexCoord0.y);
    orthoDepthMapCoord = (depthSpaceMatrix * vec4(osg_ViewMatrixInverse[3].xyz + gl_Vertex.xyz, 1.0)).xyz;
}
