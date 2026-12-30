# Part "material": step 1

Written 2026-12-22, brought up to date 2026-12-23. Nothing here has run in the engine or on a graphics card; the generated shaders were compiled by a browser on a software adapter. "Counted" = from the retail files by
`wasm-build/webgpu/gen/tools/material-census.mjs`; "computed" = a host calculation; "read" = from code or specification.

**In short:** step 1 keeps today's baked `objects` modules and changes only where their values come from. Today's material block is not
constant and today's texture group mixes the material's textures with the pass's, so both are split. A group is what has one light list (a
paging chunk or one object) and holds many materials, so a material is a uniform block and its textures in bind group 1.

## What is built
| file | what |
|---|---|
| `wasm-build/webgpu/gen/gen-wgsl.mjs` | the text pass: a second copy of each baked module that solid statics use, for the bindings of `gen_types.hpp` version 1, with its `.reflect`. Refuses what it does not know |
| `wasm-build/webgpu/gen/gen_material.hpp` | `GpuMaterial` (160 bytes), names to offsets, binding numbers, `MaterialTable` (equal materials share a slot), `GroupAnswers` (Waiting, Ready, Never for pipelines and textures) |
| `wasm-build/webgpu/gen/gen_pack.hpp` | pure: reads the file of copies, one bind group layout per group for all programs, the fixed-function state in 64 bits, the vertex inputs |
| `wasm-build/webgpu/gen/gen_gpu.hpp/.cpp` | the calls: shader modules, layouts, the materials' blocks and bind groups, pipelines, bind groups 0 and 2; answers `GroupAnswers` and gives the recorder a `DrawBinding` |
| `wasm-build/webgpu/gen/gen_pack_fetch.cpp` | fetches the file; only `gen_glue.cpp` may call it, with `?wgen=1` |
| `wasm-build/webgpu/osg/gen_state_osg.hpp/.cpp` | from the StateSets above a shape to its `MaterialDesc`; `check()` for `?wgen=check` |
| `wasm-build/webgpu/test/gen_material_test.cpp`, `gen_pack_test.cpp`, `gen_gpu_mock.cpp`, `server/test/webgpu-genmaterial.test.ts` | the proofs below |

Result on three sets of modules, the bakes of 2026-12-22 19:39 and of the release candidate of 2026-12-23, and a host translation of this branch's own shaders (with `selfGrain`): **84 programs, 126 modules, every
function byte for byte today's, all accepted by naga.** 124 programs stay on the old path: 48 environment, 28 glow, 16 dark, 8 bump maps, 24 with a texture that moves.

- **Bindings.** Group 0: 0 frame block, 1 second frame block, 2 group matrices, 3 lights, 4 group lights. Group 1: 0 the material's block, then a fixed place per map
  (texture 1 + 2n, sampler 2 + 2n: diffuse, normal, detail, decal, emissive, specular). Group 2: shadow map 0 at 0 and 1, shadow map 1 at 2 and 3, sky at 4 and 5. Vertex input 7: the group's number.
- A module declares only what it reads. The vertex stage has one storage buffer, the fragment stage at most three.
- **A new member of today's material block stops the pass** until it is put in `MATERIAL` (constant) or `FRAME2` (follows weather or place) by hand. That is meant.
- The blocks lie in buffers of 256 slots of 256 bytes. More materials add a buffer; none ever moves, because a move would void every bind group and bundle.
- `gen_types.hpp`'s `packed` cannot be the member's name in the shader: WGSL reserves the word. There it is `pairs`.
- **The file:** `node wasm-build/webgpu/gen/gen-wgsl.mjs --pack play/gen-wgsl.txt` after `wgsl-bake.mjs` (`deploy/build-prod.sh` does it) writes all copies with their sidecars into one text
  and its `.br`. It is no part of `openmw.data`. It carries the bake's `content.hash`: a file of another build is refused, and everything stays on the old path.

## How the answer works (`GroupAnswers`)
- `enter(handle, group)`, `left(handle)`, then once a frame before the cull `refresh(table, assets, out)`: only changes come out. A ready group costs nothing.
- The first time every pipeline and texture of a group is asked for, so all the work starts at once; after that only the first missing one.
- Never: a part has no copy of its module, the card refused a pipeline or texture, there is nothing to draw, or the material was given back too early.
- Vertices are not in it; `worse(a, b)` joins that answer to this one.
- A texture that went takes its groups back to Waiting for at least one frame, even if it is there again, because bind group and bundles name the old view.

## In the engine (step 1)
- **Who stays on the old path** is decided in one place, `StateReader`: OSG's own stacks are filled from the camera down to the shape on a `State` that is never applied, so OVERRIDE, PROTECTED
  and defines go by OSG's rules. Refused: blending, no depth test or write, a depth range, lines and points, a sorted bin, an attribute or GL mode not on the list, a uniform of the frame set lower
  down (fog, sun), a missing member of the block, a texture drawn in the game, streamed, instanced or index-less shapes. Each reason is logged once.
- `matF0` and `matParams` come from no StateSet when a surface has none of its own (`SharedUniformStateUpdater`), so the defaults of `pbrlite.hpp` are used.
- `ghostLook` (the fade of ghosts, new since the first list) is in the material's block, 8 bytes at 144.
- **Shaders and textures must be the shape's own**, not from above the scene root: when shadows go on or off another StateSet stands there, with a texture of its own on unit 0. GL state, defines
  and the block's members may come from above; the shadow sets have none (read).
- **Pipelines** are made asynchronously, at most 8 at once, the rest wait in a line, each in an error scope; a refused one means Never for its surfaces. There is no synchronous way.
- **Checked in a browser** (`gen/gen-pipecheck.mjs`, Chromium 159, software adapter, default limits): all 126 modules and all 84 pairs, with 1 and 4 samples, are accepted with the layouts of
  `gen_gpu.cpp`. The vertex buffers there are a stand-in, not a real mesh.
- **What went:** a lost texture, a mesh uploaded again or moved, an arena with a new buffer, new filters or another pass (samples, formats) all do the same: the groups concerned answer Waiting for a
  frame and are recorded again. A lost device: all is made again on demand.
- Bind groups 0 and 2 are compared by handle and hold references, so an address that is used again cannot be mistaken for the old object.

## What the towns need (counted; NPCs, creatures, ground and grass left out)
Solid = opaque, no alpha test, no blending, not animated, not moving, not skinned.

| cells around | objects | draws, all / solid | materials, all / solid | textures | their size on the GPU | size + format + mip classes |
|---|---|---|---|---|---|---|
| Balmora 3x3 | 1,489 | 6,067 / 3,391 | 171 / 116 | 154 | 3.1 MiB | 26 |
| Balmora 5x5 | 3,828 | 16,036 / 6,891 | 259 / 191 | 226 | 4.5 MiB | 32 |
| Balmora 7x7 | 7,975 | 32,840 / 13,963 | 433 / 357 | 358 | 7.3 MiB | 35 |
| Vivec 5x5 | 4,054 | 20,004 / 10,369 | 343 / 278 | 307 | 8.8 MiB | 39 |
| most of any 5x5 | | - / 11,503 | 435 / - | 357 | 9.1 MiB | 48 |
| most of any 7x7 | | - / 20,583 | 504 / - | 422 | 11.1 MiB | 56 |
| most of any interior | | - / 2,804 | 246 / - | 226 | 4.5 MiB | 38 |

In the last three rows each number is the largest found anywhere, so one row can mix several places.

- Draws are one per shape and placement, before culling and before distant objects are merged. More than half of Balmora's are blended in the
  files (leaves); the mesh fixes that turn some into alpha tests are not applied here.
- **Every placed object in the five towns looked at (3x3 to 7x7) has only a base texture, or none**, but for 4 shapes with an environment
  map near Ald-ruhn. In all retail meshes, of 29,612 solid drawables 54 have an environment map, 30 a dark map, 2 a glow map, none detail or decal.
- All 4,262 textures the meshes name take 119.8 MiB, in 133 classes. Texture memory is not a problem on any tier; the generated
  maps are the larger part (their budget today: 48 MB on mid, 96 MB on high).

## Variants
What is fixed for a session (shadow maps 1 or 2, pbr, dither) adds no variant within it.

| tier | fragment modules for the towns' solid statics |
|---|---|
| low (1 shadow map, no pbr, no generated maps) | 2: base texture, none |
| mid (2, pbr, generated normal map) | 3: + base with normal map |
| high (2, pbr, normal and gloss map) | 3: base, none, base with normal and gloss map |

One vertex module each. Shadows on and off is a uniform. The bake holds 23 solid map combinations; dark, glow and environment maps stay
on the old path in step 1 (86 drawables in the whole game, and see the slots below).

## Layout
| group | holds | changes |
|---|---|---|
| 0 | frame block (today's 512 bytes), second frame block (96 bytes), storage: groups, lights, group lights | contents each frame, bindings never |
| 1 | the material's block, textures and samplers, 0 to 3 pairs in the towns | per material |
| 2 | the pass's textures: shadow maps, sky | when one is made anew |
| 3 | free: light and shadow parts | |

- **Second frame block.** The material block holds `aerialHaze`, `sunDirectness`, `webDayCap`, `pbrState` (wetness), `pbrEnvSky/Horizon/Ground` and, in the
  vertex stage, `viewmodelDepth`. The first seven follow weather, hour and place: with them in it, every material would be rewritten whenever the weather moves.
  The frame block has no room left (512 of 512).
- **Group 2.** Shadow maps and sky are baked into group 1 beside the material's textures. Left there, one new shadow map would void every material's bind group.
- **Material:** 160 bytes, one 256-byte slot each, a uniform in group 1. No dynamic offsets.
- **Matrices:** no solid module reads `osg_ModelViewProjectionMatrix` (0 of 80 vertex, 0 of 128 fragment): the position is projection * (model-view * vertex). So 112 bytes a group do, not 176.
- **Light:** 80 bytes, once per frame and view, the first 64 as today, plus one list a group (68 bytes) in **today's order** (the order of a sum changes its last bits). Today each list is 2,064 bytes.
- **Group number:** an instance-rate vertex attribute (location 7), handed on flat. Its buffer is bound once a group at an offset, so no optional feature is needed.
- **Dropped:** `lastShader`, `reflectionMap` and `opaqueDepthTex` are bound today but no solid module reaches them (naga `--compact`).

**Slots between the stages** (16 allowed): base texture on low 9, mid/high 11; with a normal map 13; with normal and gloss map 14. The group number makes that
**15 at most**. The hardware clip variant takes one more: 16, just allowed. A second base-side map on high (dark, glow, environment) would be 16, and 17 with clipping: refused.

**Limits needed, all within the defaults:** 3 of 4 bind groups, 3 of 8 storage buffers, 3 of 12 uniform buffers, 6 of 16 textures, largest buffer under 4 of 128 MiB.
Compatibility mode allows 0 storage buffers in the vertex stage: such a device stays on the old path. Features: `texture-compression-bc`, as today.

## The second frame block (bind group 0, uniform, 96 bytes)
Offsets read back from the SPIR-V naga writes, and the C++ struct checked by the compiler:

```cpp
struct alignas(16) FrameBlock2 {
    float aerialHaze[4];                 //  0
    float pbrState[4];                   // 16
    float pbrEnvSky[3];                  // 32
    float viewmodelShade;                // 44  0 for the world: only the first-person arms have one (OT3-1211, `?ownshadow=1`)
    float pbrEnvHorizon[3]; float pad1;  // 48
    float pbrEnvGround[3];  float pad2;  // 64
    float viewmodelDepth[2];             // 80  (0, 0) for the world
    float webDayCap;                     // 88
    float sunDirectness;                 // 92
};
```

## Equal depth between the two paths: `@invariant` (in since 24 December, OT3-2593)
- `wgsl-bake.mjs` marks the position of every vertex module, the clip variants too, and stops at a module without exactly one. The copies keep the mark, and
  `gen-wgsl.mjs` refuses a module without it: **a bake from before `8caf6d38c` cannot be used.** Not baked yet.
- WGSL promises equal positions between two shaders only with the mark, and only "if the data and control flow match". They match: all 210 `objects` vertex modules compute the position by the
  same steps (names of temporaries aside), and the new modules are those same functions. They read the matrix from another kind of buffer; the specification does not say in so many
  words that this still counts as the same data flow.
- The ground depends on it too: its later layers are tested with EQUAL (`terrain/material.cpp`).
- **Cost on the card:** the compiler may no longer reorder that sum. Expected small, not measured. It can move a depth by a last bit, so today's pictures should be compared once.

## Windows that glow (OT3-1245, `?windowlight=1`)
Twelve bytes at offset 128, `windowGlow`: how brightly the lamp behind the pane burns, the pane's floor and its gain (`docs/graphics-overhaul/windows-at-night.md`). `objects.frag` reads it in every object, so without
a place for it the whole shader file fails. It is 0 in every shape taken here. A lit pane has a `windowGlow` of its own that moves with the hour, and a chunk is read once: taken, its lamp would stand still at the
hour it was loaded. So `gen_world_osg.cpp` (`knownUniform`) leaves that pane to the old path, by itself; its neighbours in the merged group are taken. At most 29 such draws in 3x3 cells, by reading. To take
them too, the light has to come from the group (`GpuGroupMatrices::normal[3]`), which needs the hand-written shader of step 2. A tree without the look has no such value: 0, the bytes of before.
"By itself" holds for merged chunks. Elsewhere (a live house in Mournhold, a piece the chunk did not merge) the whole object is judged as one and goes to the old path with its pane.

## Flames that move with their lamp (OT3-1240, `?flamebreath=1`)
Four bytes at offset 152, `flameBreath`. `objects.frag` reads it in every object, but only the particles of a flame ever get one of their own, and particles are drawn by the old path. 0 in every shape taken here.

## Falling water (OT3-1264)
One float, `whiteWater`, in the last free place of that row: 1 on a waterfall's sheets, 0.5 on Vivec's palace pools, 0 everywhere else. `ShaderVisitor` sets it with `?whitewater=1`. The ground reads it through the
shared lighting code and has 0 there. A tree without the look has no such value; the block is then the one of before, byte for byte. Most falls move or blend and stay on the old path anyway.

## Same value as today: how it is shown
1. For each module, each time the pass runs: with the old names put back, the functions equal the baked ones byte for byte, or it stops.
2. The places: the C++ structs, the pass's tables and the offsets and strides in the SPIR-V naga writes are compared member by member; the light list is unpacked with the shader's own formula.
   That the engine puts the right value under a name is shown only by `?wgen=check` (`StateReader::check`: the draw of today beside our material, first difference of each kind logged).
3. **The matrices would be the one real difference** if the GPU multiplied them (not in step 1). Computed in 32 bits against today's 64-bit product around Balmora, 41,724 points in view: from world
   coordinates up to 0.075 pixel off; **relative to a cell's corner up to 0.005 pixel and 0.002 units of depth**. So world and cull should store positions relative to an origin near the camera.
   Not bit-equal: a surface exactly on another one, drawn by the other path, may flicker. Such pairs should go down one path together.
4. Pixels on a card: with bench, when there is a slot.

## Textures under a recorded bundle
A submit that names a destroyed texture is refused whole, so that frame is lost. Read in `wgpu_scene.cpp`: a texture let go while a frame is open waits in
`texGraveyard` until after the submit; between two frames it is destroyed **at once**. Bundles recorded earlier may be run in the frame that follows, if it goes
after the cull has chosen its groups (OSG frees objects at the start of a draw).

**Proposal for the owner of the texture cache (after the release; nothing is changed yet).** It replaces the earlier idea of a claim that keeps textures alive:
1. While the new path is on, `releaseTex` always buries: `if (frameOpen || genOn) texGraveyard.push_back(t.texture);`. The destroy then waits for the next submit.
2. Beside `moved.one(...)` in the three places a texture goes (`textureFor` putting a new version in, `forgetObject`, a render target whose creation failed): tell
   `MaterialTable::textureGone(id)`. `Moved` itself cannot serve: it counts per bucket and does not say which.

Then: this frame still draws the old texture; before the next cull the groups answer Waiting and go to the old path, the bind group is made again, they come back. No veto, no second owner.
- **A generated map arrives:** as today, it shows when the object is next built; that is a remove and an add with another module.
- **Shadow map or sky made anew:** all bundles of that view are recorded again (group 2). Rare: size or tier change, a texture the card refused.
- A bundle belongs to one view, because it records the frame block's offset. Step 1: the main view only.

## Texture arrays: not in step 1
Bind groups in a bundle are recorded once, so arrays would save the page nothing. What they would save the GPU process, in Balmora 3x3: 171 materials become 29 pipeline and
class pairs (5x5: 259 become 37). A handful needs several arrays bound at once and a choice in the shader (`textureSampleGrad`, allowed in non-uniform control flow).
If they come back: textures of equal size, format **and mip count** share an array, nothing resized. Many retail chains stop at 8 pixels, so 256x256 alone makes three classes;
putting them together would drop small levels, which changes the far picture and is the lead's call. Found on the way: 62 opaque BC1 textures are unpacked to 8 times
their size because of their transparent index; setting alpha to 1 in the shader would avoid that.
**Ground** (settled with part terrain for step 2): 133 texture files, all DXT1 256x256, none with a transparent index; 99 have 6 levels (down to 8 pixels), 34 all 9 (counted). So two arrays,
and one bit of the layer number says which; no level is dropped or made. One layer number serves colour and generated relief.

## Needed from the others
- **world:** `acquire` a material when a part enters, `release` it when the part has left; which state makes a drawable solid.
- **lead:** `setBase()`, `endFrame()` after the submit, the listener's calls passed on; the light function's signature for step 2.
- **cull:** bundles per view and pipeline, sorted by material.

Sources: [limits](https://www.w3.org/TR/webgpu/#limits), [stage slots](https://www.w3.org/TR/webgpu/#abstract-opdef-validating-inter-stage-interfaces), [indirect first instance](https://www.w3.org/TR/webgpu/#indirect-first-instance),
[submit](https://www.w3.org/TR/webgpu/#dom-gpuqueue-submit), [textureSampleGrad](https://www.w3.org/TR/WGSL/#texturesamplegrad) (draft of 2026-11-16, read 2026-12-22).

## The ground (step 2, OT3-2602; `?wgen=1&wgenground=1`, off by default)

Today's picture, drawn by the new path: no new borders, no single pass.

- **A piece of land is a group, its passes are its parts**, all with the same mesh. The bundle keeps their order: the first writes depth
  (`SRC_ALPHA, ZERO`), each later one adds its light where the depth is equal (`SRC_ALPHA, ONE`). That needs the `@invariant`
  position (OT3-2593). A piece goes over with all of its passes or with none (`goodPasses`, `gen_ground.hpp`).
- **Its own layout of bind group 1:** the block has 304 bytes (the statics' 160, both texture matrices, `layerGrain`) and nine maps;
  with the pass's three that is 12 of 16 textures. Material blocks lie 512 bytes apart now instead of 256.
- **Its own file of shader copies**, `gen-wgsl.txt.ground`, fetched only with the switch.
- **Claimed is a flag on the TerrainDrawable, not a node mask**: only the scene camera's walk passes the piece over. Shadow maps, water,
  the local map, rain and picking find it as before.
- **Stays old:** pieces of a cell or more (their texture is a picture drawn in the game), and the ground without distant terrain.
- Nobody sets `osg_FrontMaterial_*` on the ground. The shaders read 0 there, and so do the copies.

What only a run can show: the picture; whether anything lies exactly in the plane of the ground (the later passes come right behind the
first now, not after all other solid things); how much time it saves.

## Cut-outs (step 2, OT3-2589, OT3-2592; `?wgen=1&wgencut=1`, off by default)

Leaves, fences and other surfaces with an alpha test and no blending, of still objects and paged chunks. Same block, maps, layouts and
depth as a solid surface; the test stands in the shader, as today.

- **Claimed** as solid shapes are: the switch adds one trait to the list of what is allowed (`world_claim.hpp`). A tree goes over whole
  instead of only its trunk. What blends, moves, glows or is animated stays old.
- **`MaterialDesc::state`** has two more things: that it is a cut-out (bit 61) and which comparison it makes (bits 58 to 60). Whoever
  draws depth alone needs both, and `alphaRef` and the first texture. `packState()` sets none of these bits.
- **Its own file of shader copies**, `gen-wgsl.txt.cutout`, fetched only with the switch; the statics' file is byte for byte what it was.
- **Alpha to coverage** is never on in the web build (OT3-1601), so its programs have no copy and such a surface would stay old.
- With `?wgenshadow=1` the new path does not cast their shadow yet: a group with a cut-out stays old then.

What only a run can show: the picture (edges of leaves near and far), and the time saved.
