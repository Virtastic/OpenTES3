#ifndef LIB_WATER_FALLFOAM
#define LIB_WATER_FALLFOAM

// OT3-1257: the white churn where a waterfall lands. The places come from the engine (mwrender/fallfoot.hpp), the
// froth from the water's own normal map: no new texture, no pass.
uniform vec4 fallFoam[6];  // world x, y, radius, strength
uniform int fallFoamCount; // 0: none near, or the look is off

const float FALL_FOAM_SCALE = 1.0 / 150.0; // one repeat of the froth, in units
const float FALL_FOAM_RATE = 0.9;          // it is born and gone in a little over a second
const float FALL_FOAM_GROW = 0.8;          // and runs outward so much of its way in that time
const float FALL_FOAM_COVER = 0.8;         // the water still shows through

// The plunge that is strongest at p: the way from its middle in units, and its strength here, 0 to 1.
// No texture is read in the loop.
vec3 omw_fallFoamAt(vec2 p)
{
    vec3 best = vec3(0.0);
    for (int i = 0; i < 6; ++i)
    {
        if (i >= fallFoamCount)
            break;
        vec2 way = p - fallFoam[i].xy;
        float here = fallFoam[i].w * (1.0 - smoothstep(0.25, 1.0, length(way) / fallFoam[i].z));
        if (here > best.z)
            best = vec3(way, here);
    }
    return best;
}

// How much of a pixel is froth. Two layers grow from the middle, each fades out before it starts again. Whole in the
// middle, broken into flecks at the rim. `unitsPerPixel` is taken by the caller outside any branch; `crest` is 1 where
// a ring of the ripple map stands high.
float omw_fallFroth(sampler2D nm, vec3 plunge, vec2 seed, float unitsPerPixel, float t, float crest)
{
#if @useGLES
    float lod = log2(max(unitsPerPixel * FALL_FOAM_SCALE * float(textureSize(nm, 0).x), 1.0));
    vec2 uv = plunge.xy * FALL_FOAM_SCALE;
    float ta = t * FALL_FOAM_RATE;
    float tb = ta + 0.5;
    float pa = fract(ta);
    float pb = fract(tb);
    vec2 ua = uv / (1.0 + FALL_FOAM_GROW * pa) + seed + fract(vec2(0.383, 0.617) * floor(ta));
    vec2 ub = uv / (1.0 + FALL_FOAM_GROW * pb) - seed + fract(vec2(0.617, 0.217) * floor(tb));
    vec2 na = textureLod(nm, ua, lod).xy;
    vec2 nb = textureLod(nm, ub, lod).xy;
    float bulge = mix(na.x + na.y, nb.x + nb.y, abs(2.0 * pa - 1.0)) - 1.0;
    float froth = clamp(0.5 + 3.5 * bulge, 0.0, 1.0);
    float here = min(plunge.z * (0.85 + 0.4 * crest), 1.0);
    return smoothstep(0.8 - 0.9 * here, 1.05 - 0.9 * here, froth) * smoothstep(0.0, 0.15, here) * FALL_FOAM_COVER;
#else
    return 0.0;
#endif
}

#endif
