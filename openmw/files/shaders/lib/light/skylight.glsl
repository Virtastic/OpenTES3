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

#endif
