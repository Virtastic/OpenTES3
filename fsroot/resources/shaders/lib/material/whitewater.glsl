#ifndef LIB_MATERIAL_WHITEWATER
#define LIB_MATERIAL_WHITEWATER

// OT3-1264: falling water is not stone. Light goes into it and comes out again all round, so its shaded side is not
// dark, and it glints where the streaks bulge. `whiteWater` is 1 for the sheets of a fall, 0.5 for the palace pools of
// Vivec, 0 for everything else (sceneutil/whitewater.hpp).

const float WHITE_WATER_WRAP = 0.6;    // how far past its edge the light creeps round
const float WHITE_WATER_BACK = 0.35;   // what comes through from behind
const float WHITE_WATER_SHADE = 0.6;   // what of both is left in a shadow: the lit water above and beside it shines in
const float WHITE_WATER_RELIEF = 2.0;  // how steep the streaks are, by the texture's brightness

// The share of the sun's light to add to its plain N.L, which is already there.
float whiteWaterScatter(float NdotL, float shadowing)
{
    float wrapped = max((NdotL + WHITE_WATER_WRAP) / (1.0 + WHITE_WATER_WRAP), 0.0);
    float extra = max(wrapped - max(NdotL, 0.0), 0.0) + WHITE_WATER_BACK * max(-NdotL, 0.0);
    return extra * mix(WHITE_WATER_SHADE, 1.0, shadowing);
}

// The normal of a streak: a bright one stands out. The slope runs along the sheet's own two directions, which have no
// length where the water lies flat (a lip, a pool), so that stays smooth. Whichever way the texture lies on the sheet,
// every bulge has a side to either hand: a mirrored one glints as well. `uvStep` is fwidth(uv), taken by the caller
// outside any branch.
vec3 whiteWaterNormal(sampler2D map, vec2 uv, vec2 uvStep, vec3 viewNormal, vec3 viewUp, float amount)
{
#if @useGLES
    const vec3 LUMA = vec3(0.3, 0.59, 0.11);
    vec2 size = vec2(textureSize(map, 0));
    vec2 texels = uvStep * size;
    float px = max(max(texels.x, texels.y), 1.0); // how many of them a screen pixel covers
    float lod = log2(px);
    float here = dot(textureLod(map, uv, lod).xyz, LUMA);
    float beside = dot(textureLod(map, uv + vec2(1.5 * px / size.x, 0.0), lod).xyz, LUMA);
    float below = dot(textureLod(map, uv + vec2(0.0, 1.5 * px / size.y), lod).xyz, LUMA);
    float strength = WHITE_WATER_RELIEF * amount;
    float s = clamp((beside - here) * strength, -0.5, 0.5);
    float t = clamp((below - here) * strength, -0.5, 0.5);
    vec3 across = cross(viewUp, viewNormal);
    vec3 along = cross(viewNormal, across);
    return normalize(viewNormal - across * s - along * t);
#else
    return viewNormal;
#endif
}

#endif
