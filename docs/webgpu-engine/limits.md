# How close the shaders are to WebGPU's default limits

Measured 2026-12-22 on the whole shader bake (1,412 shaders, 1,328 programs, tip `5b735985e`), from the modules and their
`.reflect` files. The engine asks a device for the default limits (only the texture size is raised), so these are the limits
on every card, a strong one too.

| limit | most used | allowed |
|---|---|---|
| **values from the vertex to the fragment stage** | **16** | **16** |
| sampled textures a stage (`terrain_layers`: four layers) | 14 | 16 |
| samplers a stage | 14 | 16 |
| vertex attributes | 8 | 16 |
| uniform blocks a stage | 4 | 12 |
| uniform blocks with a dynamic offset a pipeline, both stages together | 5 | 8 |
| largest uniform block | 2,640 bytes | 65,536 bytes |
| storage buffers a stage | 0 | 8 |

**Do not add a varying to `objects.vert` / `objects.frag` without taking one away.** Three vertex shaders use all 16. The one
with every map has: vertex colour, two shadow coordinates, the clip distance, five texture coordinates (diffuse, glow,
environment, normal, gloss), view position, normal, tangent, the sky direction of PBR-lite, and `normalToViewMatrix`, a
mat3, which is three values. The other two are env-mapped things lit in the vertex shader (four light sums). Twenty more use 15.
In the variants with a hardware clip plane the clip distance is no varying but still takes one place.

One too many does not go unseen: the shader bake stops (`wgsl-prep.mjs pairLocations`: 16 at most), and so does
`tintcheck.mjs`. But then the build stops, not the change that caused it.

**Where there is room if one is needed** (not done): `passClipDist` is one float and fits into the free fourth part of
`passViewPos`. That gives one place back in every one of them.

To measure again: bake, then `node wasm-build/webgpu/tintcheck.mjs [bake dir]`, and the same with `--firefox`: every program as
a pipeline on a device with the default limits.
