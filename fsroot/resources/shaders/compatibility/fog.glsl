#if @skyBlending
#include "lib/core/fragment.h.glsl"

uniform float skyBlendingStart;
#endif

// OT3-1186 (E1): the height-aware exponential aerial haze under the linear land fog. x = sigma per unit
// (0 = off: interiors, underwater, [Fog] web aerial haze = false), y = the distance it starts at, z = the
// atmosphere's scale height. Set at the root by RenderingManager from MWRender::WebAerial (webaerial.hpp,
// which this mirrors and the host test checks). The camera and the surface heights come from the view
// matrix, so nothing new moves per frame.
uniform vec4 aerialHaze;
uniform mat4 osg_ViewMatrixInverse;

#include "lib/sky/horizon.glsl"

// OT3-1225: where the surface is from the eye, in view space; the haze over it has the colour of the sky in that direction.
vec3 fogLook = vec3(0.0);

vec3 fogColour(float fogValue)
{
#if @useGLES
    if (gl_Fog.density != 0.0 && fogValue > 0.0) // near land has no haze to colour
        return airAlong(fogLook, osg_ViewMatrixInverse);
#endif
    return gl_Fog.color.xyz;
}

float aerialHazeFog(float fogValue, float dist, float worldZ)
{
    if (aerialHaze.x <= 0.0)
        return fogValue;
    float zc = osg_ViewMatrixInverse[3].z;
    float h = aerialHaze.z;
    float a = (max(worldZ, 0.0) - zc) / h;
    float shape = abs(a) < 1e-3 ? 1.0 - 0.5 * a : (1.0 - exp(-a)) / a;
    float rho = min(exp(-(zc - 1300.0) / h) * shape, 3.0);
    return 1.0 - (1.0 - fogValue) * exp(-aerialHaze.x * max(0.0, dist - aerialHaze.y) * rho);
}

vec4 applyFogAtDistZ(vec4 color, float euclideanDist, float linearDist, float far, float worldZ)
{
#if @radialFog
    float dist = euclideanDist;
#else
    float dist = abs(linearDist);
#endif
#if @exponentialFog
    float fogValue = 1.0 - exp(-2.0 * max(0.0, dist - gl_Fog.start/2.0) / (gl_Fog.end - gl_Fog.start/2.0));
#else
    float fogValue = clamp((dist - gl_Fog.start) * gl_Fog.scale, 0.0, 1.0);
#endif
    fogValue = aerialHazeFog(fogValue, dist, worldZ);
#ifdef ADDITIVE_BLENDING
    color.xyz *= 1.0 - fogValue;
#else
    color.xyz = mix(color.xyz, fogColour(fogValue), fogValue);
#endif

#if @skyBlending
    float fadeValue = clamp((far - dist) / (far - skyBlendingStart), 0.0, 1.0);
    fadeValue *= fadeValue;
#ifdef ADDITIVE_BLENDING
    color.xyz *= fadeValue;
#else
    color.xyz = mix(sampleSkyColor(gl_FragCoord.xy / screenRes), color.xyz, fadeValue);
#endif
#endif

    return color;
}

// The surface's view position gives its world height for the haze.
vec4 applyFogAtDistView(vec4 color, float euclideanDist, float linearDist, float far, vec3 viewPos)
{
    fogLook = viewPos;
    return applyFogAtDistZ(color, euclideanDist, linearDist, far, (osg_ViewMatrixInverse * vec4(viewPos, 1.0)).z);
}

vec4 applyFogAtPos(vec4 color, vec3 pos, float far)
{
    return applyFogAtDistView(color, length(pos), pos.z, far, pos);
}

// Any other caller: the surface taken at the eye's height.
vec4 applyFogAtDist(vec4 color, float euclideanDist, float linearDist, float far)
{
    return applyFogAtDistZ(color, euclideanDist, linearDist, far, osg_ViewMatrixInverse[3].z);
}
