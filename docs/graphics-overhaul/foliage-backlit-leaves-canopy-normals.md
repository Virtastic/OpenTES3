# Foliage: half the leaves render black, trees are flat cards, and leaves darken with distance

Area: realism track (lighting and materials), new subject. Priority: **P2** (V1, V2), **P3** (V3a, V3b). Researched
2026-12-01 (eleventh standing agent, pass 14) from release 2c's frames (s1068 `edge-aa`, s1280 `drawup`), every tree
NIF in the three BSAs (normals and vertex colours read raw), every alpha-tested texture those NIFs use (all stored
mip levels decoded, DXT1/DXT3 alpha included), and the engine's lighting code. Related: `vegetation-wind-sway.md`
(the same placements: 13,358 trees, 33,297 small plants), `materials-pbr-lite.md` (the class table),
`skin-hair-eyes-heads.md` K1 (the same wrap idea for skin), OT3-1070 (the browser mip builder), OT3-1129
(groundcover), OT3-1110 (tone curve).

## What the frames show

In `edge-aa/webgl2-high-balmora-rooftops-on.png` (noon, Clear) the West Gash trees on the hill behind Balmora are dark
green on some leaf cards and **black on others**: in a 80 x 80 crop the 5th-percentile luma is 13 and the minimum 3,
on a sunlit hill whose own p50 is 67. The near tree at the left edge has p5 21. The Bitter Coast trees in
`webgl2-high-seyda-coast-on.png` read as blue-grey cut-outs; in `drawup/webgl2-seyda-docks-dusk.png` the trees
against the sunset are silhouettes. Anti-aliasing plays no part: the edge AA pass never ran in these frames (nor on
live; `edgeaa.omwfx` failed to parse on every client until `e0a2ba654`, queued for release 5), and the black cards are
whole cards, not edges, so AA would not change them either.

## What the data says

1. **No vertex colours, no two-sided flag: the black is lighting.** None of the 70 tree NIFs (`flora_tree_*`,
   `flora_bc_tree_*`, `flora_tree_bm_*`, `flora_ashtree_*`, `flora_treedead_*`) has vertex colours on its leaf
   shapes, and none has an `NiStencilProperty` (so no draw-both-sides). Their leaf cards are **modelled twice, back to
   back**: the card vertex normals split evenly between up and down (for example `flora_tree_wg_01`: 41% down, 46% up,
   13% sideways; `flora_tree_bm_01` 41/42/18; `flora_bc_tree_02` 30/45/25). From any eye you see the copy whose
   normal faces you.
2. **The engine lights a leaf card like a wall.** `files/shaders/lib/light/util.glsl` `lambert()` is
   `max(dot(N, L), 0)` for every object; only groundcover (`#define GROUNDCOVER`) takes the absolute value with an
   eye term, which is the two-sided foliage rule. A tree card whose visible face points away from the sun gets the
   ambient term only: Clear's `137, 140, 160` (0.55) times a dark texture (`tx_leaves_04` mean luma 43) is 24 before
   the mips darken it (point 4), against about 54 for a card facing the sun.
3. **How many cards that is,** computed from the leaf-card normals (shapes of 16 vertices or fewer) of four common
   trees, for the face you see:

   | tree | noon, sun 70 degrees up: across / toward / away from the sun | dusk, sun 7 degrees up: across / toward / away |
   |---|---|---|
   | `flora_tree_wg_01` (West Gash) | 50% / 61% / 39% dark | 50% / **91%** / 9% |
   | `flora_tree_ai_05` (Ascadian Isles) | 54% / 50% / 50% | 42% / **88%** / 12% |
   | `flora_bc_tree_02` (Bitter Coast) | 54% / 52% / 48% | 47% / **90%** / 10% |

   So at noon about half of every canopy is ambient-only, scattered card by card (the black-and-green noise of the
   frame), and a tree seen against a low sun is 90% ambient: a black cut-out, where a real canopy glows green-gold
   at its edges with light coming through the leaves (leaf transmittance is about as large as leaf reflectance in
   the green).
4. **Leaves also get darker with distance, in the shipped mips.** 76 alpha-tested textures are used by the flora
   meshes; 68 of them have **black transparent texels** (RGB luma under 30; DXT1's punch-through is black by format)
   and their stored mips were averaged with that black. The opaque texels' mean luma against level 0: median 0.91 at
   level 3 and **0.87 at level 4** (a tree 40-80 m away at 1080p); 42 textures are below 0.9 at level 4. Worst:
   `tx_bm_shrub_01` 0.69, `tx_bm_pine_stages_01` 0.71, `tx_bm_pine_02a` 0.76, `tx_chokeweed_01` 0.73,
   `tx_leaves_04` (the West Gash canopy) 0.77, `tx_bc_leaves_02` 0.80. Bilinear filtering at the alpha-test edge adds
   only 2-10% more (simulated per level: 0.94-0.99 on the tree leaves, 0.86-0.92 on the Bloodmoon shrubs). Coverage
   holds (the mips were made with it), except the West Gash twig cards `tx_branches_01/02`, which thin to 60% and 36%
   at levels 4 and 5.

## Proposal

- **V1, two-sided leaves that let light through.** For pixels of the foliage class, light the face you see with the
  normal turned toward the eye (`N = gl_FrontFacing ? N : -N` is not enough for doubled cards; use
  `N *= sign(dot(N, V))`), and add a transmission term for the light coming from behind:
  `trans = t * max(-dot(N, L), 0) * (0.5 + 0.5 * pow(max(dot(-V, L), 0), 4))`, with `t = 0.35`, tinted by the
  albedo's own chroma (`albedo * normalize(albedo + 0.05) * 1.7`, so a Bitter Coast blue-green stays blue-green and a
  Grazelands yellow stays yellow), multiplied by the sun's shadow factor so inner leaves in the canopy's shadow stay
  dark. At noon the dark cards go from 0.55 to about 0.8 of a texel's value (sun side about 1.25): the canopy still
  has a shade side, no longer black noise. Against the sunset the rim leaves glow in the sun's colour.
- **V2, canopy normals.** At load, bend each leaf-card vertex normal toward the direction from the canopy's centre
  (`S = normalize(P - C)`, `C` the centre of the bound of the NIF's leaf shapes):
  `N' = normalize(0.7 * S + 0.3 * N * sign(dot(N, S)))`, both copies of a card getting the same result. Trees then
  shade as volumes (sun side bright, far side dark, a soft terminator), which is what makes a tree read as real at
  50 m. Morrowind's tree shapes, textures and colours stay as they are.
- **V3, keep the leaves' colour at range.** V3a (every tier): a per-texture gain for mip levels 1-5 (the measured
  `L0 / Ln` ratios, at most 1.45), applied in the shader from the derivative LOD
  (`log2(max(length(dFdx(uv * size)), length(dFdy(uv * size))))`); no memory. V3b (high only): OT3-1070's
  `s3tcdecode` decodes level 0 of the 76 textures, and the mips are rebuilt alpha-weighted (premultiply, box, divide)
  with the transparent texels' RGB bled from their neighbours; 18 MB of RGBA8 instead of 4.6 MB, in idle time only.

## How-to

Files: `files/shaders/lib/light/util.glsl` (and its `fsroot/resources/shaders/` mirror),
`files/shaders/compatibility/objects.frag` / `objects.vert`, `components/shader/shadervisitor.cpp` (the `@webFoliage`
define, set from the class table), `files/data/materials/materials.yaml` (the class table of `materials-pbr-lite.md`;
class `foliage` lists the 76 textures, generated by the scratch tool's rule below), `components/nifosg/nifloader.cpp`
(V2, the normal rewrite where the `osg::Geometry` is built), `components/resource/imagemanager.cpp` and
`s3tcdecode.hpp` (V3b), `wasm-build/webgpu/permutations.mjs` and the WGSL object shader (the same three changes),
`play/index.html` (`?foliage=0`, `[Shaders] web foliage lighting`).

1. **List:** the foliage class = textures used by a mesh under `meshes\f\` (or `meshes\o\` flora) whose level 0 has at
   least 5% texels with alpha under 0.5. The 76 of this note; keep the list in `materials.yaml` (names only; no art).
2. **V1, shader:** a `lambertFoliage(N, L, V)` beside `lambert()` in `util.glsl` that returns the front term on the
   eye-facing normal plus the transmission term above; `doLighting` calls it under `#if @webFoliage` for the sun, and
   for point lights the same with `t = 0.2` (lanterns behind leaves). The shadow factor already multiplies the sun's
   diffuse, so pass the transmission through the same product. WebGPU: the same in WGSL.
3. **V2, loader:** after the NIF's shapes are read, for each shape whose base texture is in the class, take `C` = the
   centre of the union bound of those shapes in the NIF's root space, and rewrite the normal array as above. Bump
   the mesh cache key so object paging's merged chunks use the new normals.

   **Checked in pass 16** (OpenTES3's `objectpaging.cpp` 900-990 and `components/sceneutil/optimizer.cpp` 375-400):
   - **The merged chunks keep the loader's per-vertex normals.** Object paging clones the template's drawables
     (`DEEP_COPY_DRAWABLES`) under a `MatrixTransform` and runs `FLATTEN_STATIC_TRANSFORMS | REMOVE_REDUNDANT_NODES |
     MERGE_GEOMETRY`. The flatten step moves normals through `osgUtil::TransformAttributeFunctor`, which multiplies
     by the inverse matrix's 3x3 and normalizes, so a scaled tree stays unit length. The merge step concatenates the
     arrays, and nothing recomputes or smooths a normal on the way. So V2's rewritten normals reach the far chunks
     unchanged, once the cache key changes.
   - The merge refuses to join geometry whose normal bindings differ (`COMPARE_BINDING`, optimizer.cpp 970), so V2
     must keep the per-vertex binding.
   - The retail data has no groundcover records (OpenMW's groundcover comes from mods), so a texture shared with the
     tree list is not a question until OT3-1129 adds grass.
4. **V3a:** at StateSet creation for the class, compute the gains once from the stored mips (decode only the mean
   colour of opaque texels per level: the DXT endpoints are enough) and set a `uniform vec4 foliageMipGain` (levels
   1-4; level 5 and up reuse the 4th); in the shader multiply the albedo by the gain at the derivative LOD.
5. **V3b:** behind `[Shaders] web foliage mips = true` (page: high), decode level 0 with `s3tcdecode`, rebuild the
   chain alpha-weighted, upload RGBA8; skip V3a's gain for those textures.
6. **Test:** s1068's `high-balmora-rooftops` and `high-seyda-coast` poses and s1280's `seyda-docks` (dusk, looking
   along the pier toward the sunset trees), `?foliage=0` against default. **Pass:** in the canopy boxes (Balmora hill
   trees x 600-730, y 110-260; Seyda coast trees x 940-1280, y 100-260) the 5th-percentile luma rises from 13 to at
   least 25 at noon, the median rises at most 20% (the canopy keeps a shade side); at dusk the canopy's mean rises at
   least 10 levels and its hue stays within 15 degrees of the noon canopy's; outside the boxes the frames differ by
   under 1 level on average. Turn sequences: no new flips (the card-by-card noise is what V1 removes).

**Cost per tier:** V1 about 10 ALU per foliage pixel (canopies are 5-20% of an outdoor frame), every tier; V2 a few
microseconds per tree mesh at load (70 meshes, 300-3,300 vertices), none per frame; V3a one uniform and about 6 ALU
per foliage pixel, every tier; V3b about 13 MB more texture memory and 76 decodes of 256 px in idle time, high only.
Download: none. Licences: none (our own shader maths on the player's data; the groundcover rule it extends is in
OpenMW's own `util.glsl`, GPL-3.0 like the rest of the engine). **Needs:** an engine rebake (shaders on both
renderers, loader); no peer rebuild.
