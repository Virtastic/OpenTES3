#ifndef LIB_SKY_HORIZON
#define LIB_SKY_HORIZON

// OT3-1209, OT3-1225 (?skycurve=1): the colour of the air in the direction one looks. The sky (sky.frag) and the haze over
// the land (fog.glsl) both take it from here, so that they cannot differ where they meet, and a far mountain has the colour
// of the sky behind it. From the weather's fog colour at the horizon to its sky colour 30 degrees up, on a curve;
// toward a low sun the glow of its light, away from it cooler. Weathers without a sun send no glow (skycurve.hpp).
//
// What was free in uniforms that are there anyway carries it:
//   gl_Fog.density  0 = off (rooms, under water, the map, the figure: the flat fog and the original's dome); else the
//                   weather's sky colour as a whole number, below zero in the water's mirror, where the main camera's
//                   matrices take down for up;
//   sun_diffuse.w   1 = no glow, 0 = all of it.
const float SKY_GLOW = 0.55;
const float SKY_COOL = 0.35;

// 0xRRGGBB, whole and exact in a float.
vec3 skyZenith(float number)
{
    float n = abs(number);
    float r = floor(n / 65536.0);
    float g = floor((n - r * 65536.0) / 256.0);
    return vec3(r, g, n - r * 65536.0 - g * 256.0) / 255.0;
}

// How much the air scatters of a light in this direction (Henyey-Greenstein, 0.65), 1 at the light itself.
float skyGlow(float toSun)
{
    float p = 0.1225 / (1.4225 - 1.3 * toSun);
    return p * sqrt(p);
}

// up: the sine of the height above the horizon; toSun: the cosine of the angle to the sun; glow: 0 .. 1
vec3 airColour(vec3 horizon, vec3 zenith, vec3 sunColour, float glow, float up, float toSun)
{
    float height = clamp(up, 0.0, 1.0);
    vec3 air = mix(horizon, zenith, pow(smoothstep(0.0, 0.5, height), 0.6));
    air = mix(air, zenith, SKY_COOL * glow * max(-toSun, 0.0) * (1.0 - height));
    return air + sunColour * max(vec3(1.0) - air, vec3(0.0)) * (SKY_GLOW * glow * skyGlow(toSun) * (1.0 - height));
}

#if @useGLES
// Guard: the linked-shader merge can pull this block in more than once per compiled unit (lib/light/bindings.glsl).
#ifndef OMW_SUN_UNIFORMS
#define OMW_SUN_UNIFORMS
uniform vec4 sun_position;
uniform vec4 sun_diffuse;
uniform vec4 sun_ambient;
uniform vec4 sun_specular;
#define sun DirectionalLight(sun_position, sun_diffuse, sun_ambient, sun_specular)
#endif

float airToSun(vec3 lookDir)
{
    return dot(lookDir, sun_position.xyz) / max(length(sun_position.xyz), 1e-4);
}

// look: from the eye, in view space, any length; viewToWorld: osg_ViewMatrixInverse
vec3 airAlong(vec3 look, mat4 viewToWorld)
{
    vec3 lookDir = look / max(length(look), 1e-4);
    float up = (viewToWorld * vec4(lookDir, 0.0)).z * sign(gl_Fog.density);
    return airColour(gl_Fog.color.xyz, skyZenith(gl_Fog.density), sun_diffuse.xyz, 1.0 - sun_diffuse.w, up, airToSun(lookDir));
}
#endif

#endif
