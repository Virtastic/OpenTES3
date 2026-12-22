# Terrain texture transitions: the 7.3 m crossfade and the grid staircase (OT3-1065, pass 38)

> **Rebuild (pass 328): obsolete as written, step 2.** Better borders are part terrain's (`ot3-fan-b7-groundblend`). HB4 has no meaning in one pass. What was measured here still counts.

**Priority: P2** (HB1, HB2), P3 (HB3, HB4). Realism track, next to R5 (OT3-1157, generated normal and gloss maps),
OT3-1073 (single-pass terrain, shipped as the grouped passes), OT3-1143 (terrain detail texture), OT3-1152 (triplanar on
steep slopes) and `terrain-vertex-colour-baked-shade.md`. Notes only. Measured on the retail masters and BSAs
(read-only) with scratch readers that are not in the repo.

## How the land's textures meet today

- Every exterior `LAND` record carries `VTEX`, a 16 x 16 grid of land-texture ids per cell: **one texture per
  512 x 512 units (7.3 m) square**. Each texture also tiles exactly once per square
  (`Storage::getTextureTileCount` = 16 per cell).
- `Storage::getBlendmaps` (`components/esmterrain/storage.cpp:493-560`) turns the grid into one 8-bit alpha blendmap
  per texture, upscaled 2x with nearest sampling ("to look like Vanilla"). `BlendmapTexMat` (`components/terrain/material.cpp:26-58`)
  shifts it by a quarter texel, as vanilla does. `ChunkManager::createPasses` (`chunkmanager.cpp:232-240`) makes each
  blendmap a `Texture2D` with OSG's default filters: **linear**, mipmapped.
- The result is that two textures meet in a **linear crossfade 256 units (3.6 m) wide**, centred on the edge of the
  512-unit square. Both textures are visible at once, each at half strength in the middle: a ghosted smear, not an
  edge. The edges follow the 512-unit grid, so a diagonal border between rock and grass is a staircase of 7.3 m
  steps with rounded corners.
- On the web, `terrain_layers.frag` (OT3-1073, `createGroupedPasses`) sums up to four layers in one pass,
  `rgb = sum(w_i * tex_i) / W`, `alpha = W`, and lights the result once. A chunk with more layers takes more passes,
  added with `SRC_ALPHA, ONE`. Chunks of one cell or more (`composite map level = 0`) are drawn from a 512-texel
  composite map, rendered once by the per-layer `terrain.frag` path.
- This is vanilla's look. Upstream OpenMW also blends linearly. A web search found no OpenMW option or community
  shader that blends terrain layers by height. MGE XE does not change terrain blending either.

## Measured

All 1,415 `LAND` records with `VTEX` (Morrowind, Tribunal and Bloodmoon, later plugins winning), 225,239 texture
squares **above water** (any vertex of the square above 0). The sea floor is left out: it is mostly one sand and one
mudflat texture.

| measure | value |
|---|---|
| neighbouring squares with different textures | **39.1%** of the 439,984 edges (32.1% with the sea floor) |
| squares on a texture border | **81.6%** |
| land inside a two-texture crossfade (each weight 0.1-0.9) | **30.5%** |
| border squares where the border turns (it changes along both x and y): the staircase corners | **52.6%** |
| isolated squares (all four neighbours another texture) | 2.0% |
| distinct textures in a 2 x 2 group of squares (the most one bilinear blendmap lookup can mix) | 1: 29.2%, 2: 65.6%, **3: 5.1%, 4: 0.1%** |
| distinct textures per cell | median 6, up to 15 |
| roads (`*road*` textures) | 2.6% of the land |

The regions with the most borders are West Gash (44.4% of edges), Molag Amur (43.2%), the Grazelands (42.7%),
Red Mountain (41.4%) and the Ascadian Isles (41.0%). The Bitter Coast has the fewest (25.9%): it is mostly one mud.

**Which borders.** Sorted by material class (keywords in the texture name: rock or stone, soil, grass or scrub,
cooled lava, snow):

- **64%** are between two textures of the same class. The two largest pairs are deliberate variants that break up
  the tiling: `tx_rm_grayrock_01` / `tx_rm_rock_01` (18.1% of all borders, Red Mountain and the Ashlands) and
  `tx_land_darkstone01` / `02` (9.4%, the Azura's Coast and Sheogorad islands).
- **36%** are between materials: rock and grass 9.1%, grass and soil 7.7%, rock and soil 7.1%, lava and rock 6.2%,
  and others.
- **Contrast.** The two textures' mean colours differ by 24.7 (RGB distance, 0-255) on average, weighted by border
  length. Of the borders, 46% differ by 20 or more and 12.7% by 40 or more: for example `tx_rock_wg_01` against
  `tx_scrubplain_01` (42.1), `tx_ma_crackedearth` against `tx_ma_lava03` (41.0) and the darkstone variants (38.1). These
  are the smears a player sees.
- Example cells: darkstone variants at (13, -10) and (14, 12), Azura's Coast; Red Mountain rock variants at (11, -2),
  Molag Amur, and (6, 8), the Ashlands; a road through grass at (5, -8), Ascadian Isles; West Gash rock against scrub
  at (-10, 12); cracked earth against lava at (8, 2), Molag Amur.

**The textures.** The 78 land textures used above water are all 256 x 256 DXT1, with no alpha channel (Morrowind's
have 6 mips, Bloodmoon's 9). So there is no height map to blend by and no spare channel to carry one. The luminance
spread differs a lot from texture to texture: the standard deviation is 7.7 for `tx_bc_mud` and `tx_bm_snow_01`,
21-26 for `tx_land_darkstone01`/`02`, `tx_ma_lava03` and `tx_land_darkgravel`, and 37-45 for Solstheim's snow-on-rock
textures. Pebbles, cobbles, rock faces and gravel are bright on top and dark in the cracks, so their luminance is a
fair stand-in for height. Grass and moss are noisier, which still gives a natural ragged edge.

**Chunks and passes.** The grouped path draws four layers a pass, so the number of layers in a chunk (its squares plus
the one-square border of `getBlendmapSize`) decides whether a height blend can see every layer at once:

| chunk (near the player first) | chunks | 4 layers or fewer: one pass | mean passes | layers p50 / p95 |
|---|---|---|---|---|
| 1/8 cell (`mMinSize`, nearest) | 61,092 | **99.7%** | 1.00 | 2 / 3 |
| 1/4 cell | 16,131 | 88.7% | 1.11 | 3 / 5 |
| 1/2 cell | 4,299 | 53.8% | 1.48 | 4 / 7 |
| 1 cell and more | composite map | (per-layer path, rendered once) | | 6 / 11 |

## What goes wrong for realism

1. **Ghosting.** In about a third of the land, two ground textures show through each other at partial strength:
   grass printed over rock, cracks over cracks. Real ground does not cross-fade. Grass and dust fill the low parts
   first and stones stick out of them, so a border between two materials is irregular and sharp at close range.
2. **The staircase.** Borders follow the 512-unit grid. Half of all border squares are corners, so diagonal borders
   (coasts, road bends, the edge of a lava flow) read as rows of 7.3 m steps. This is one of the clearest
   "1990s heightmap" signs left once the lighting is modern.
3. **The variant patchwork.** The darkstone and Red Mountain variant pairs exist to break up repetition, but
   because they are painted square by square and smeared, they read as blotches on the same 7.3 m grid. A crisp
   height blend would make those squares *more* visible. They need a soft, irregular border instead (HB3).

## Improvements

- **HB1: height-weighted blending in `terrain_layers.frag` (P2).** Each layer's height is its texel's luminance,
  normalised with the texture's own mean and spread. Use it to sharpen the bilinear blend weights:
  `b_i = max(w_i + s*h_i - max_j(w_j + s*h_j) + d, 0)` (only where `w_i > 0`), then `w'_i = W * b_i / sum(b)`. The
  group's total `W` is kept, so the multi-pass sum is unchanged. That makes it exact in every one-pass chunk (99.7%
  of the nearest chunks) and in every pixel whose two or three textures fall in the same group. Where a pixel's
  textures straddle two groups, the blend is linear, as today. With `s` at 0 the blend is today's, so this is one
  uniform away from vanilla. Free in assets: the luminance is computed from the diffuse sample already taken.
- **HB2: break the grid with a world-space warp of the blendmap lookup (P2).** Before sampling, offset `blendMapUV`
  by a low-frequency value noise of up to ±0.3 of a square (about 150 units), in world space so chunks join
  seamlessly. Borders then wander like natural edges, and the 7.3 m steps disappear at walking distance. The warp
  stays under half a square, so a road one square wide stays unbroken. One ALU hash noise, or one fetch from a
  64 x 64 R8 noise texture.
- **HB3: softness per pair (P3).** Use a small depth `d` (crisp) between material classes, and a large one
  (0.35, soft) inside a class such as the variant pairs. Read the class from the texture-name class table that
  `materials-pbr-lite.md` already proposes. This keeps the anti-tiling variants as soft, warped mottling instead of
  turning them into crisp tiles.
- **HB4: put a chunk's adjacent layers in the same group (P3).** For chunks of more than four layers (11% of the
  quarter-cell chunks, 46% of the half-cell chunks), order the layers at load so that textures that border each other
  share a pass group (a greedy partition on the border counts of the chunk's own grid). Then HB1 is exact almost
  everywhere. The full fix is OT3-1073's texture-array and index-map follow-up (the archived terrain note), where a
  pixel reads its up to four textures by index and needs no groups at all.

Leave the composite maps (one cell and more, about 117 m away and beyond) linear for now, but not because the change
is invisible. On flat ground the crossfade covers 2-4 px there at 1080p. **Correction (pass 40):** on a slope that
faces the player the composite's 256-unit crossfade is 256 / 8.8 = **about 29 px** wide at 8,192 units
(`terrain-composite-map-lod-border.md`), so on Red Mountain's flanks, the Ashlands ridges and the West Gash valleys a
crisp near side (HB1/HB2) next to a soft composite would show as a line at the LOD border. Ship HB1/HB2 together with
that note's CM1 (`composite map level = 1`, which moves the composite out of view on low and mid and to the edge of
view on high), or with CM2 (HB1/HB2 rendered into the composite) where composites stay in view. Revisit too if the
very-high tier (OT3-1116) moves the composite border out.

## Risks

- **Look.** Crisp borders change the character of the land. Keep it Morrowind: the same textures, the same painted
  layout and the same 7.3 m tiling, with only the border shape changed. `s` and `d` are uniforms, so the
  maintainer can tune it live (`?terrainblend=`). Some borders will look worse crisp (the variant pairs); HB3 covers
  them, so HB1 should ship together with HB3's soft default for same-class pairs.
- **Luminance is not height** for every texture. Dark grass blades sink under bright dirt. On balance this still reads
  as grass in hollows, which is natural, but check the grass-on-road pairs at (5, -8). OT3-1157's generated maps could
  later supply a real height (the alpha of the generated normal map). HB1 would then read that instead.
- **Seams.** The warp must be computed in world space from the same position in every chunk and LOD. A chunk border
  between a one-pass chunk (exact) and a multi-pass chunk (exact only within groups) can differ in a few pixels until
  HB4 is in.
- **Browser and multiplayer:** none beyond the shader. It is purely visual: collision, physics and the server are not
  affected. WebGPU needs the new define in
  `wasm-build/webgpu/permutations.mjs`.
- **Licence:** none. Height blending and value noise are textbook techniques; we write our own shader. No assets.

## HOW-TO

1. **Per-layer height statistics at load.** In `ChunkManager::createPasses` (`components/terrain/chunkmanager.cpp:214-228`),
   for each `TextureLayer` compute `heightBias = -meanL` and `heightScale = 1 / (4 * stdL)` from the diffuse
   texture's image: decode the 32 x 32 mip (64 DXT1 blocks; use level 0 for an uncompressed image). Cache the result
   by texture path in `TextureManager`, so each of the ~80 land textures is decoded once per session. Store it on
   `TextureLayer` as `osg::Vec2f mHeightScaleBias`.
2. **Uniforms.** In `createGroupedPasses` (`components/terrain/material.cpp`, the loop that binds `diffuseMap<k>`), add
   `heightSB<k>` (`vec2`) for each layer of the group, plus three shared uniforms from settings: `terrainHeightBlend`
   (`s`, 0 = off), `terrainBlendDepth` (`d`) and `terrainWarp` (amplitude in squares). Add a define `heightBlend`
   (`"1"` when `s > 0` at startup), so the off path compiles to today's shader byte for byte.
3. **Shader, HB1.** In `files/shaders/compatibility/terrain_layers.frag` (and its twin tree, as
   `server/test/terrainpasses.test.ts` checks both), sample all the group's textures first, then:
   ```glsl
   #if @heightBlend
   float h0 = clamp(0.5 + (dot(t0, vec3(0.2126, 0.7152, 0.0722)) * 255.0 + heightSB0.y) * heightSB0.x, 0.0, 1.0);
   // ... h1..h3 the same; a0 = w0 + terrainHeightBlend * h0 for w0 > 0, else -1.0
   float top = max(max(a0, a1), max(a2, a3));
   vec4 b = max(vec4(a0, a1, a2, a3) - (top - terrainBlendDepth), 0.0) * step(vec4(1e-4), vec4(w0, w1, w2, w3));
   vec4 wn = b * (coverage / max(dot(b, vec4(1.0)), 1e-5));   // keeps W: the multi-pass sum is unchanged
   #endif
   ```
   Then form `layers = sum(wn_i * t_i)` and output `layers / max(coverage, 1e-5)` with `alpha = coverage`, as now.
   **HB3:** make `terrainBlendDepth` a per-layer `float` (the class softness). The pair's depth is the larger of the
   two dominant layers' values.
4. **Shader, HB2.** Before the blendmap lookups:
   `blendMapUV += terrainWarp * (vnoise(worldXY / 1536.0) - 0.5) / blendmapTexelsPerChunk`. `worldXY` comes from a new
   varying (`terrain.vert` already has the model position; the chunk's world origin is a uniform). Both the
   grouped path and `terrain.frag` take the warp: the per-layer path also draws the near chunks under
   `?terrainpasses=multi` and with mods' normal maps. The composite path does not.
5. **HB4.** In `Storage::getBlendmaps` (`components/esmterrain/storage.cpp`), after `textureIds` is filled, count the
   borders between each pair of layer ids in the chunk. If there are more than four layers, reorder `layerList` and
   `blendmaps` greedily: start with the layer that has the most borders, and fill each group of four with the
   layers that have the most borders to the group so far. Only the order changes, not the content.
6. **Settings and page.** Add `[Terrain] web height blend`, `web blend depth` and `web blend warp` to
   `files/settings-default.cfg` (in the web-only block). Add `?terrainblend=0|1` and `?blendwarp=N` to
   `play/index.html`'s `[Terrain]` writer (next to `vertex lod mod`), for A/B. Defaults on every tier: `s = 0.6`,
   `d = 0.12` across classes and `0.35` within a class, warp `0.3`.
7. **WebGPU.** Add `heightBlend` to the `terrain_layers.frag` permutations in `wasm-build/webgpu/permutations.mjs`
   (layer counts 1-4 x last pass x height blend), and let `server/test/webgpu-wgsl.test.ts` translate the new ones.
8. **Tests.** `server/test/terrainpasses.test.ts` already replays the grouped pass maths in TypeScript. Extend it:
   with `s = 0` the output equals today's. For any weights the group alpha stays `W`, so the multi-pass sum is
   unchanged. A two-layer 50/50 pixel with heights 0.8 and 0.2 gives the first layer the weight 1 (with `d` 0.12).
   The shader text carries the `step(1e-4, w)` guard (no weight for an absent layer). A host unit test for the
   HB4 grouping checks that, on a synthetic 8-layer chunk, fewer cross-group borders are left than in the
   first-seen order.
9. **Prove it** (engine rebake; the shaders and the C++ are baked into `openmw.data`). Run s1280 with a new
   `DRAWUP_PLACES` set at the example cells: (5, -8) the road, (-10, 12) West Gash, (8, 2) the Molag Amur lava edge,
   (13, -10) darkstone and (11, -2) the Red Mountain variants. Take noon stills from 2 m eye height looking down 30
   degrees, and from 30 m. Pair each with `?terrainblend=0` on the same bake. Read: crossfade pixels (both layers
   visible) down, border length per square up (the staircase gone), and no seams at chunk borders (a
   column-difference detector at the chunk lines). Then run s992's walk with frame times, both renderers.

**Cost per tier** (1080p, terrain on about 40-60% of the screen; the reference iGPU of
`budget-realism-per-tier-combined.md`):

| tier | what | GPU | CPU and memory |
|---|---|---|---|
| low | HB1 + HB2 (ALU noise), HB3 table | +0.05-0.10 ms (about 30 ALU a layer, 2-3 layers per pixel) | load: one 32 x 32 decode for each of ~80 textures (<5 ms in total, once); 8 floats a pass |
| mid | the same | +0.03-0.06 ms | the same |
| high | the same, plus HB4 | +0.02-0.04 ms | HB4: a border count per chunk at load (microseconds) |

No download, no new textures, no extra draw calls and no extra passes. Effort: HB1 + HB3 about 3-4 days with tests,
HB2 1-2 days, HB4 1 day. Each needs an engine rebake.
