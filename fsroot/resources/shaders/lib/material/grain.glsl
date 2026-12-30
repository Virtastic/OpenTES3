#ifndef LIB_MATERIAL_GRAIN
#define LIB_MATERIAL_GRAIN

// OT3-2213: grain up close. A surface within a few metres stretches its texture 2 to 10 times and goes blurred. An even
// material (materials.yaml `grain`: rock, soil, bark, plaster) is multiplied by its own fine structure, four times
// smaller: itself at uv * 4 over its own mip two levels down, brightness only. Four is whole, so it meets itself at
// the tile's border. `dx` and `dy` are dFdx(uv) and dFdy(uv), taken by the caller outside any branch.
// OT3-3650: seen at a flat angle a texture is stretched sideways long after it is dense towards the horizon, and the
// coarser of the two directions ended the grain 4.7 m ahead on level ground. An amount of 2 (`web far grain`) goes by the
// finer one, as the filter of the texture itself does: to 13 m at 1080 rows. Two limits keep it calm while one walks: a
// direction 8 times denser than the other counts (half of the filter's 16), and the fine read is half a mip level soft.
float selfGrainScale(sampler2D map, vec2 uv, vec2 dx, vec2 dy, float amount)
{
#if @useGLES
    if (amount <= 0.0)
        return 1.0;
    vec2 size = vec2(textureSize(map, 0));
    vec2 texels = (abs(dx) + abs(dy)) * size; // how many of them a screen pixel covers
    float px = max(texels.x, texels.y);
    float across = length(dx * size);
    float down = length(dy * size);
    bool finer = amount > 1.5;
    if (finer)
        px = max(min(across, down), max(across, down) / 8.0);
    px = max(px, 0.0001);
    float close = clamp(-log2(px) - 1.0, 0.0, 1.0) * min(amount, 1.0); // from 2 times stretched, full at 4 times
    if (close <= 0.0)
        return 1.0;
    vec3 fine;
    vec3 coarse;
    if (finer)
    {
        // The coarse read covers four times the fine one, and in each direction four texels at the least: less would be the same picture.
        vec2 fineX = dx * 5.66; // 4 * sqrt(2)
        vec2 fineY = dy * 5.66;
        fine = textureGrad(map, uv * 4.0, fineX, fineY).xyz;
        coarse = textureGrad(map, uv * 4.0, fineX * max(4.0, 0.707 / max(across, 0.0001)), fineY * max(4.0, 0.707 / max(down, 0.0001))).xyz;
    }
    else
    {
        float lod = max(0.0, log2(px * 4.0));
        fine = textureLod(map, uv * 4.0, lod).xyz;
        coarse = textureLod(map, uv * 4.0, lod + 2.0).xyz;
    }
    float hi = dot(fine, vec3(0.3, 0.59, 0.11));
    float lo = dot(coarse, vec3(0.3, 0.59, 0.11));
    return clamp(1.0 + 0.6 * close * ((hi + 0.05) / (lo + 0.05) - 1.0), 0.7, 1.35);
#else
    return 1.0;
#endif
}

#endif
