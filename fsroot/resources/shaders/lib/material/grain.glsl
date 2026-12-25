#ifndef LIB_MATERIAL_GRAIN
#define LIB_MATERIAL_GRAIN

// OT3-2213: grain up close. A surface within a few metres stretches its texture 2 to 10 times and goes blurred. An even
// material (materials.yaml `grain`: rock, soil, bark, plaster) is multiplied by its own fine structure, four times
// smaller: itself at uv * 4 over its own mip two levels down, brightness only. Four is whole, so it meets itself at
// the tile's border. `uvStep` is fwidth(uv), taken by the caller outside any branch.
float selfGrainScale(sampler2D map, vec2 uv, vec2 uvStep, float amount)
{
#if @useGLES
    if (amount <= 0.0)
        return 1.0;
    vec2 texels = uvStep * vec2(textureSize(map, 0)); // how many of them a screen pixel covers
    float px = max(max(texels.x, texels.y), 0.0001);
    float close = clamp(-log2(px) - 1.0, 0.0, 1.0) * amount; // from 2 times stretched, full at 4 times
    if (close <= 0.0)
        return 1.0;
    float lod = max(0.0, log2(px * 4.0));
    float hi = dot(textureLod(map, uv * 4.0, lod).xyz, vec3(0.3, 0.59, 0.11));
    float lo = dot(textureLod(map, uv * 4.0, lod + 2.0).xyz, vec3(0.3, 0.59, 0.11));
    return clamp(1.0 + 0.6 * close * ((hi + 0.05) / (lo + 0.05) - 1.0), 0.7, 1.35);
#else
    return 1.0;
#endif
}

#endif
