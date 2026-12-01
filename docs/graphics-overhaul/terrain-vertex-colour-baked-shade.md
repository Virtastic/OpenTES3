# Terrain vertex colours: the painted shade under every tree (OT3-1065, pass 20)

**Priority: P2.** Realism track, related to R2 (AO and contact shadows, OT3-1133), OT3-1048 (cascades), OT3-1145
(soft PCF) and the foliage note. Notes only. Measured on the retail masters (read-only), with a scratch reader that
is not in the repo.

## What the land's vertex colours are

Every exterior `LAND` record can carry `VCLR`, a 65 x 65 RGB colour per vertex (one vertex every 128 units). The
terrain multiplies its texture by it, for **both the ambient and the direct light**. `components/terrain/material.cpp:213`
sets `colorMode = 2` (AmbientAndDiffuse), so `vertexcolors.glsl` returns `passColor` for `getDiffuseColor()` and
`getAmbientColor()`. `terrain.frag` then computes `lighting = diffuseColor * diffuseLight + ambientColor * ambientLight`,
so the sun and the lamps are darkened by the paint as much as the sky light is. That matches vanilla's fixed-function
colour material. The web forces per-pixel lighting (`play/index.html:3214`), so the change below is a fragment-shader
change.

**Measured over 1,540 `LAND` records** (1,341 with `VCLR`; the 199 without are all sea cells with no land above
water), on the 3.37 M vertices above water:

| measure | value |
|---|---|
| mean luma of the paint | **0.69**: on average the land is drawn 31% darker than its textures |
| vertices below 0.6 / below 0.5 | 44% / 30% (a peak at 0.4-0.5 holds 22% of the land) |
| pure white (no paint) | 20% |
| tint | the same faint warm cast everywhere (R +3%, B -4% of the mean); the Bitter Coast is darker and warmer (mean 0.60, B -7.6%); Solstheim is almost neutral. There is no per-region colour coding. |
| smoothness | neighbouring vertices differ by 0.075 luma on average, against 0.25 for two random vertices of the same cell: broad strokes, painted at the 128-unit grid |
| by slope | flat 0.74, 20-30 degrees 0.68, steeper 0.67: steep ground is painted a little darker |
| by facing (slopes over 15 degrees) | NE 0.71, N and E 0.70, S 0.65, SW 0.645. The game's sun is in the south (`setSunDirection`: position `(400 orbit, -75, 400 - abs(400 orbit))`), so the paint does **not** encode the sun. If anything it runs against it, and it is small. Leave it. |
| by height | flat (0.68-0.71 in every 1,024-unit band) |

**The shade disc under trees.** Around each of the 12,985 tree placements, the paint averaged over 8 directions at
each radius (trees with no other placement within 512 units, 1,461 of them):

| radius from the trunk (units) | 0 | 128 | 256 | 384 | 512 | 768 | 1024 |
|---|---|---|---|---|---|---|---|
| trees (isolated, 512) | **0.42** | 0.46 | 0.66 | 0.81 | 0.79 | 0.73 | 0.74 |
| small plants (isolated, 512) | 0.52 | 0.55 | 0.62 | 0.69 | 0.72 | 0.72 | 0.71 |
| rocks (isolated, 512) | 0.56 | 0.56 | 0.57 | 0.59 | 0.61 | 0.64 | 0.66 |
| buildings (isolated, 512) | 0.77 | 0.76 | 0.75 | 0.74 | 0.72 | 0.70 | 0.69 |
| random land with no placement within 1,024 | 0.77 | | 0.76 | | | | 0.75 (at 1,024) |

- **70% of all trees** (8,725 of 12,443 with a full ring on land) sit on a disc at least 0.1 darker than the ring at
  384 units. The median depth is 0.22 luma (p25 0.12, p75 0.31). The disc's radius is about 250-300 units at scale 1.
- The disc is **round and centred on the trunk**. The 8 directions agree within 0.01-0.02 at every radius, for trees,
  plants, rocks and buildings alike. It is painted sky occlusion (a canopy hides part of the sky), not a baked sun
  shadow.
- Rocks have none (they are sunk into the land), and buildings stand on lighter, cleared ground.
- The rest of the paint is not occlusion. A high-pass of the paint (luma over its 7 x 7 neighbourhood mean) flags 21%
  of the vertices as locally darker by 20%, but only 24% of those are within 384 units of a tree or plant (the base
  rate is 16%). Most local dark strokes are dirt and variety painted by hand, so they are **albedo**.

## What goes wrong under modern lighting

1. **A dark stain in sunlight, with the real shadow somewhere else.** With `match sunlight to sun = true`, the sun's
   elevation is about 79 degrees at noon, 36 degrees at 09:00 and 0 at 06:00 and 20:00. A canopy throws its shadow
   0.19 x its height from the trunk at noon and 1.4x at 09:00, and much more towards dusk.
   - **Measured canopy heights (pass 22).** From the tree NIFs' vertices (each shape's own transform; parent nodes
     ignored) times each placement's scale, over 12,801 of the 13,364 placements of `flora_tree_*`, `flora_bc_tree_*`,
     `flora_ashtree_*` and `flora_emp_parasol_*` (the 531 unmeasured are the four `flora_tree_0N` meshes and stumps):
     the tree top is p25 506, **p50 627**, p75 750, p90 913 units; the canopy's own height (the median of the
     vertices in the upper 60%) is p25 329, **p50 423**, p75 624. The earlier 600-unit estimate was the tree top, not
     the canopy.
   - So the canopy's shadow centre lands 64 / **82** / 121 units from the trunk at noon (on the disc, whose ring
     reaches 0.81 at 384 units) and 452 / **582** / 859 units at 09:00 (clear of the disc for the median tree, at its
     edge for the smallest quarter). The finding stands, about half an hour later in the morning for small trees: from
     about 09:30 to 14:30 each tree has two dark patches: the painted disc under the trunk, lit by full sun, and the
     real shadow map's shadow (OT3-985: object shadows are on for mid and high) beside it on bright ground.
   - **Paged trees do cast.** Object paging's merged chunks carry `Mask_Static` (`objectpaging.cpp:1015, :1032`), the
     chunk manager adds that to the terrain root's mask (`quadtreeworld.cpp:652`), and `object shadows = true` puts
     `Mask_Static` in the shadow cast mask (`renderingmanager.cpp:227-229`; the page sets terrain shadows on, so the
     traversal enters the terrain root). V2's assumption holds on mid and high, within the shadow distance.
   - Worked example: Clear, 09:30, ambient about 0.55, sun times N.L about 0.6. The disc in sun is
     `0.42 x (0.55 + 0.6) = 0.48`, against the sunlit ground at the ring, `0.80 x 1.15 = 0.92`. That is a blot at 0.52x
     its surroundings where nothing casts a shadow. A canopy hides part of the sky, not the sun, so sunlit ground under
     its edge should lose only part of its sky light.
2. **At noon it doubles.** The real shadow lands on the disc: `0.42 x ambient` under the tree, which is right for
   canopy shade. The proposal keeps this case as it is.
3. **The discs come and go with terrain LOD.** `Storage::fillVertexBuffers` (`components/esmterrain/storage.cpp:246-361`)
   keeps every 2^n-th vertex's colour, with no filtering. The web runs `vertex lod mod = -1` (`play/index.html:3045`)
   with a minimum chunk of 1/8 cell. That gives full detail to 8,192 units, LOD 1 (256-unit spacing) from 8,192 to
   16,384, and LOD 2 (512-unit spacing) beyond. Bilinear on the kept vertices at the trunk, against full detail:

   | vertex LOD | spacing | mean abs luma error at the trunk | disc lost (over 0.15 brighter) | made darker |
   |---|---|---|---|---|
   | 1 | 256 u | 0.041 | 3.3% | 0.5% |
   | 2 | 512 u | 0.130 | **31%** | 2.0% |
   | 3 | 1,024 u | 0.205 | 53% | 2.9% |

   The same point sampling applies to `VNML`, the normals. Past 16,384 units about a third of the forest floor's shade
   flicks on and off as chunks change LOD, and the composite maps (`terrain_composite.frag`) do not carry the paint, so
   nothing else smooths it.
4. **Exposure.** OT3-1110's tone curve and OT3-1109's eye adaptation will meter land that averages 0.69 of its
   textures. That is art, not a bug, but any exposure key has to be set on frames that include the paint (s1280's
   `isles-fields` and `ghostgate`), not on texture swatches.

## Improvements

- **V1: filter the paint and normals when a chunk drops vertices** (all tiers, CPU only). Average the 2^n x 2^n block
  (a tent filter) instead of taking one vertex. Edge vertices keep the point sample, so neighbouring chunks of
  different LOD still meet exactly. The disc then fades with distance instead of popping.
- **V2: split the disc out as occlusion, and apply it to the sky light only while real shadows exist** (mid and high,
  where object shadows are on). At land load, for each tree or plant placement in the cell, divide the paint inside
  about 300 x scale units by its own ring (384 x scale) to get `occ` = min(1, L / L_ring). Only where the ring is at
  least 0.1 brighter, so the 30% of trees without a disc and all hand-painted dirt are untouched. Store `occ` in the
  vertex colour's alpha (unused today: it is 255), and the paint divided by `occ` in RGB. In the shader the ambient
  takes `occ` in full; the direct light takes `mix(occ, 1, nearShadow)`, where `nearShadow` is 1 inside the shadow
  map's range and fades to 0 over the existing `shadow fade start`..`maximum shadow map distance` band.
  - Beyond the shadow range the result is bit-for-bit vanilla (`RGB x occ` = the paint). So the distant forest keeps
    its painted shade, which there is the only tree shadow there is.
  - Inside it, the shade comes from the shadow map, while the canopy still darkens the sky light. In the worked
    example (`occ` = 0.42 / 0.80 = 0.53, RGB 0.80) the disc in sun goes from 0.52x to
    `0.80 x (0.6 + 0.55 x 0.53) / 0.92` = 0.77x its surroundings (what is left is the canopy's sky occlusion), and
    stays at `0.42 x ambient` in shadow.
  - The cross-fade happens in the same band where the shadows fade out, so there is no new ring.
- **V3: let the generated materials respect it.** Ambient specular and rain wetness (`materials-pbr-lite.md`) on the
  land multiply by `occ` (specular occlusion: wet ground under a canopy does not mirror the sky). OT3-1133's SSAO stays
  short-range (contacts). It does not need a terrain exception, because the disc is wide sky occlusion that
  screen-space AO cannot see.
- **V4 (no change): the dirt strokes, the slope darkening and the warm cast are albedo,** and are part of Morrowind's
  look. Keep them.

## HOW-TO

**Files.** `openmw/components/esmterrain/storage.cpp` (`fillVertexBuffers`: V1, and V2's colour write),
`openmw/apps/openmw/mwrender/terrainstorage.{hpp,cpp}` (V2: the per-cell occlusion cache),
`openmw/files/shaders/compatibility/terrain.frag` and `shadows_fragment.glsl` (V2's shader), the same two files under
`fsroot/resources/shaders/compatibility/` (their `terrain.frag` differs only in its header), and
`openmw/components/terrain/material.cpp` (V2's define).

1. **V1, the LOD filter** (`storage.cpp`, `handleSample`).
   - When `sampleSize > 1` and the vertex is not on the chunk's outer row or column, average the colour (and the
     normal, renormalised) over the `sampleSize x sampleSize` source block centred on it, with tent weights, reading
     across cell borders through the existing `LandCache` and `getLand`.
   - Keep the point sample on chunk edges, so stitched neighbours match.
   - Cost: at LOD 2, 16 colour reads per kept vertex at chunk build time. That is CPU, off the frame, and well under
     0.1 ms a chunk (a 1-cell chunk at LOD 1 is 33 x 33 vertices).
2. **V2a, the occlusion layer** (`terrainstorage.cpp`).
   - On `getLand(cellLocation)`, read the cell's references the way `objectpaging.cpp:552-600`
     (`collectESM3References`) does: `cell->restore`, then `ESM::Cell::getNextRef`, honouring moved and deleted refs.
     Share one cache with object paging if it is simple to do; otherwise read again (a cell holds about 100 references).
   - Keep the `STAT` refs whose model path contains `tree` or starts with `f\flora_` (12,985 trees and 54,286 plants in
     the masters; the kelp is under water and is skipped by the height test).
   - For each one: `L_ring` = mean luma of the 8 vertices at 384 x scale. Where `L_ring - L(trunk) >= 0.1`, for each
     vertex within 300 x scale set `occ = min(occ, clamp(L / L_ring, 0.25, 1))`.
   - Keep `occ` per cell as 65 x 65 bytes, beside the `LandObject` (about 4 KB a cell).
   - In `fillVertexBuffers` write `rgb = min(255, round(paint / occ))` and `a = occ x 255`.
   - The cell-border colour fix (`fixColour`) must use the same split, or seams appear.
3. **V2b, the shader** (`terrain.frag`, in the `PER_PIXEL_LIGHTING` branch).
   - Today: `lighting = diffuseColor.xyz * diffuseLight + getAmbientColor().xyz * ambientLight + emission`.
   - New, behind `#if @terrainOcclusion`:
     ```glsl
     vec4 vc = getDiffuseColor();
     float occ = vc.a;
     float sunOcc = mix(occ, 1.0, shadowRangeWeight(euclideanDepth));
     lighting = vc.rgb * (diffuseLight * sunOcc + ambientLight * occ) + getEmissionColor().xyz;
     ```
   - Remove `gl_FragData[0].a *= diffuseColor.a` under the define, since alpha is no longer opacity. Layer blending
     uses `blendMap`, which is unchanged.
   - Add `float shadowRangeWeight(float d)` to `shadows_fragment.glsl`: `1 - clamp((d - shadowFadeStart) /
     (maximumShadowMapDistance - shadowFadeStart), 0, 1)` when `@shadows_enabled`, else `0`. It is the same expression
     as `unshadowedLightRatio`'s `fade`.
   - Set the define in `material.cpp`'s terrain defines only when `[Shadows] object shadows` is true (mid and high).
     Low keeps vanilla: there, the disc is the only tree shade.
   - The vertex-lit path (`!PER_PIXEL_LIGHTING`, `terrain.vert:69-79`) gets the same split, or a static assert that the
     web never takes it.
4. **WebGPU.** The renderer translates the same GLSL (`osg_wgpu_bridge.cpp` handles `colorMode`). Add the
   `terrainOcclusion` define to the WG5 corpus variants (`renderer-parity-measured-overhaul.md` WP2) and check that
   the vertex colour arrives as a 4-component `unorm8x4`, alpha included.
5. **V3** (with `materials-pbr-lite.md`'s steps): wherever the terrain gains ambient specular or wetness, multiply it
   by `occ`.
6. **Test.**
   - Unit: a host test of the occlusion builder on a synthetic 65 x 65 cell, a disc of 0.42 in a 0.80 ring around one
     tree. `RGB x occ` must give back the input within 1/255, `occ` must be 1 where there is no tree, and a tree
     without a disc must leave the cell untouched. A V1 test: a chunk at LOD 2 over that cell keeps a darkened trunk
     vertex (the point sample loses it on 31% of real trees), and its edge vertices equal the LOD 1 neighbour's.
   - Frames: a new s1280 pose, `isles-tree`, at `{ x: 29598, y: -55700, z: 1400 }`, yaw 0, pitch 12. It faces north at
     a lone `flora_tree_ai_03` (cell 3,-7, at 29598, -54370; nothing else within 608 units; disc 0.44 in a 0.94 ring).
     Add a `morning` hour (09:00) to `drawup.mjs` `HOURS`. Shoot noon and morning on mid and high, with the change on
     and off (a `?terrainocc=0` switch in `play/index.html`).
     - Morning, today: a dark disc at the trunk in sun and the shadow to the west-north-west.
     - Morning, with V2: the disc in sun at about 0.75 of the ring's luma (this tree's `occ` is 0.47; today about
       0.45), the shadow unchanged.
     - Noon: no visible change (shade on the disc either way).
     - Low tier: identical pixels.
   - For V1: s1280's `isles-fields` and `ghostgate` dusk stills, compared over two cameras 50 units apart (a LOD switch
     shows as a patch that changes brightness between them).
7. **Cost per tier.**
   - Low: V1 only. CPU at chunk build (under 0.1 ms a chunk), no GPU cost, no memory.
   - Mid and high: V1 plus V2. CPU at land load: one reference read per cell, plus about 50 trees and plants x 20 vertices
     (a 300-unit disc) of arithmetic, under 1 ms a cell, off the frame (paging already reads the same cells). Memory: 4 KB a loaded cell.
     GPU: one `mix`, two multiplies and one uniform-driven clamp per terrain pixel, which is negligible against the
     32-lamp loop (`budget-realism-per-tier-combined.md`). WebGPU: the same, plus one corpus variant.
   - No licences are involved: it is our own change to OpenMW's GPL-3.0 code, and nothing is shipped from the game
     data (the occlusion is computed in the browser from the player's own files).
8. **Order.** V1 can go into any bake: it is invisible except at LOD changes. V2 belongs with bake E (free realism)
   in `order-of-work-top10-realism.md`, after OT3-1048's cascades, because it relies on the shadow range being the real
   one. Judge it on the `isles-tree` morning frames before it goes on by default.
