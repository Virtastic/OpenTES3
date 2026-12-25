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

Counted again on 23 December (1,428 shaders, 1,344 programs, tip `22e25f39d`): 16 of 16 values, 14 textures, 8 attributes, 4 blocks
and 2,640 bytes, as above.

**Do not add a varying to `objects.vert` / `objects.frag` without taking one away.** Three vertex shaders use all 16. The one
with every map has: vertex colour, two shadow coordinates, the clip distance, five texture coordinates (diffuse, glow,
environment, normal, gloss), view position, normal, tangent, the sky direction of PBR-lite, and `normalToViewMatrix`, a
mat3, which is three values. The other two are env-mapped things lit in the vertex shader (four light sums). Twenty more use 15.
In the variants with a hardware clip plane the clip distance is no varying but still takes one place.

One too many does not go unseen: the shader bake stops (`wgsl-prep.mjs pairLocations`: 16 at most), and so does
`tintcheck.mjs`. But then the build stops, not the change that caused it.

**Where there is room if one is needed** (not done): `passClipDist` is one float and fits into the free fourth part of
`passViewPos`. That gives one place back in every one of them.

**The block of the frame's values is full too: 512 of 512 bytes** (`wgsl-prep.mjs FRAME_BLOCK`: matrices of the view and the
shadows, sun, fog, screen, near and far). This one is our own limit, not the card's, and nothing stops the build but the test that
expects 512 (`webgpu-wgsl.test.ts`). Offsets go in steps of 256, so one more float makes every copy of the block 768 bytes, a
third of it empty, and each camera pass writes at least one. What to do with a new value:

- **One object or one effect may have its own** (`webDayCap` on a spell, `alphaRef`, a material): do not put it in the frame's block.
  Without an entry there it lands in the block of its shader stage, which every draw fills from its own state.
- **The same for the whole picture:** put it in the free fourth part of a vector that is there already, or take a member out.

To measure again: bake, then `node wasm-build/webgpu/tintcheck.mjs [bake dir]`, and the same with `--firefox`: every program as
a pipeline on a device with the default limits.

## WebGL2: the least a card may offer

WebGPU gives every card the same device, so the table above is what every player has and what `tintcheck` tests. WebGL2 gives
each card its own limits. Counted on 23 December over the same 1,428 shaders, as Chromium's compiler leaves them (unused
values and functions gone), with the page's 32 lights and two shadow maps, high tier included:

| limit | most used | least allowed | most used by |
|---|---|---|---|
| textures, fragment | 14 declared, 11 read | 16 | `terrain_layers`, four layers; objects 11 / 8, water 10 / 8, effects 7 / 3 |
| textures, vertex | 0 | 16 | |
| textures, both stages | 14 | 32 | |
| uniform vectors, fragment | 185 (128 of them the lights) | 224 | `objects.frag`; water 184, terrain 183, SSAO 183 |
| uniform vectors, vertex | 179 | 256 | `objects.vert` |
| varying vectors | 14 packed, 16 unpacked | 15 | `objects.vert`; terrain 10, water 5 |
| varying components | 46 | 60 | `objects.vert` |
| vertex attributes | 8 | 16 | |
| uniform blocks | 0 | 12 | |

- **Nothing is dropped on such a card, because nothing has to be.** On the web the engine works with 16 texture units
  everywhere (`engine.cpp`, OT3-2234), so the unit layout of the least card is the one every harness run has.
- **Uniform vectors are not tested at the minimum:** our card and most desktops have 1,024. The only thing that went over is the
  Options menu's "max lights" from 48 up (finding 1679); the engine now keeps the lights to what fits, 40 on the least card.
- **Varyings:** 14 of 15 holds with packing, which GLSL ES 3.00 requires. One more vec3 or vec4 in the fullest `objects.vert`
  and it is 15; two more and those meshes are gone on the least card.
- The uniform counts are without packing. Chromium refuses at link by the values left in use ("uniforms count exceeds
  MAX_FRAGMENT_UNIFORM_VECTORS"); measured at its own limit of 1,024 that is 45 to 48 besides the lights where the table has 57.
