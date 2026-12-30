// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef LIB_LIGHT_SKYLIGHT
#define LIB_LIGHT_SKYLIGHT

// OT3-1175 (O1): under a sunless sky there are no hard sun shadows. The weather's Glare_View
// (interpolated, 1 on a Clear or Cloudy day, 0 in Overcast, Rain, Thunderstorm, Ashstorm, Blight,
// Snow and Blizzard) is the share of the sun's light that still arrives as a direct beam. That share
// keeps the lambert term and the shadow map; the rest is the same light arriving from the whole sky,
// unshadowed and with no N.L edge: a hemisphere term, brightest facing up, dimmest facing down.
//   result = direct * (shadowing * d) + sunColour * (SKYLIGHT_FILL * (0.5 + 0.5 N.up) * (1 - d))
// d = 1 is bit-for-bit the old `direct * shadowing`. Plain float/vec3 arithmetic only: the host test
// (wasm-build/skylight-hosttest/test.cpp) compiles this very file.
#define SKYLIGHT_FILL 0.75

vec3 sunSkySplit(vec3 direct, vec3 sunColour, float shadowing, float directness, vec3 viewNormal, vec3 viewUp)
{
    float hemisphere = 0.5 + 0.5 * dot(viewNormal, viewUp);
    return direct * (shadowing * directness) + sunColour * (SKYLIGHT_FILL * hemisphere * (1.0 - directness));
}

// OT3-3579: "up" is found by the main camera's matrix, and in the water's mirror that is the world's down: under a sunless
// sky the ground was lit from below and undersides from above. `ambientW` says where one is (below); with the switch
// shadeshape off it is 1 in the mirror too, and this gives back what it got.
vec3 skyOverhead(float ambientW, vec3 viewUp)
{
    return ambientW < 0.0 ? viewUp * -1.0 : viewUp;
}

// OT3-2884 (?shadeshape=1): the ambient light follows the direction a surface faces, so a wall, an eave or an underside in the
// shade has a shape. What the ambient is multiplied by; `strength` 1 gives
//   ground 1, a wall 1.08 (1.17 toward the sun, 1.00 away from it), an underside 0.67,
// and over all directions the mean is 1: nothing gets darker as a whole. Under a sunless sky the split above has given
// a shape already, so there it is half as strong.
// `ambientW` is the fourth number of the sun's ambient light: 1 (rooms, the inventory figure, the map, the switch off) is no
// change; 1 + strength outdoors; the same below zero in the water's mirror (lightmanager.cpp, skyOverhead).
float shadeShape(float ambientW, float directness, vec3 viewNormal, vec3 viewUp, vec3 sunDir)
{
    float strength = (abs(ambientW) - 1.0) * (0.5 + 0.5 * directness);
    if (strength <= 0.0)
        return 1.0;
    float up = dot(viewNormal, viewUp);
    float fromSky = 1.0 / 12.0 + up / 6.0 - up * up / 4.0;
    float sunward = (dot(viewNormal, sunDir) - up * dot(viewUp, sunDir)) * directness / 12.0;
    return 1.0 + strength * (fromSky + sunward);
}

#endif
