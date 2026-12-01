#ifndef LIB_WATER_CAUSTICS
#define LIB_WATER_CAUSTICS

// OT3-1315 (A3; U4 calls the same function when it lands): sun caustics, the one pattern for the floor
// seen from above and from below. Two samples of the water's own normal map at the floor point,
// scrolled against each other: where both surface slopes cancel, the refracted rays bunch up, so
// 1 - |n1 + n2| is bright in a moving net of thin lines (cubed to sharpen them). No new texture, no
// pass; 2 fetches and ~12 ALU. `p` is world xy / 180 (a cell of the net is about a metre).
float omw_caustic(sampler2D nm, vec2 p, float t)
{
    vec2 a = texture2D(nm, p + vec2(0.050, 0.020) * t).xy * 2.0 - 1.0;
    vec2 b = texture2D(nm, p * 1.37 + vec2(-0.035, 0.045) * t).xy * 2.0 - 1.0;
    float c = clamp(1.0 - length(a + b) * 1.6, 0.0, 1.0);
    return c * c * c;
}

#endif
