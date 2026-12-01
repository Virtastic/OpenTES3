# Vegetation: wind in the trees, grass and kelp that already stand in the world

Area: realism track R9 (vegetation). Priority: **P2**. Goes with OT3-1129 (grass and groundcover from a licensed mod or
procedural): that ticket adds new plants; this note makes **the ones already placed** move, which needs no assets and
no licence. Researched 2026-12-01 (fourth standing agent) from the shaders, the page settings and a read-only count of
every exterior reference in the three masters.

## Today

- **Nothing placed moves.** Retail trees, grass, reeds and kelp are statics (`STAT`). The only wind in the engine is
  in the groundcover shader (`fsroot/resources/shaders/compatibility/groundcover.vert:50-75`, `uniform float
  windSpeed`, fed from the weather's wind speed by `renderingmanager.cpp:773-774`), and retail has no groundcover.
  Clouds and rain already follow the same wind (`sky.cpp:627`, `:662`); the trees beside them stand still in an ash
  storm.
- **Statics are merged.** The page turns on object paging for the active grid too (`play/index.html:3030-3032`,
  `object paging active grid = true`), so near statics are merged into chunk geometry with their vertices
  pre-transformed: a shader cannot find "this tree's base" from a node transform. Whatever drives the sway must be in
  the vertices before the merge.

## What the world holds (measured)

Exterior references in Morrowind, Tribunal and Bloodmoon whose static uses a flora mesh (the `f\` and `x\flora_`
models), 158,373 exterior references in all:

| kind | statics | placements | the most placed |
|---|---|---|---|
| trees | 77 | 13,358 | `flora_ashtree_04` 1078, `flora_ashtree_07` 1010, `flora_ashtree_06` 847 |
| small plants (kelp, grass, reeds, lilies, fungi) | 74 | 33,297 | kelp 01-04: 18,167 (underwater), `flora_ash_grass_w_01` 2003, `flora_bc_grass_01` 1379, the two lilypads 1984 |
| other `f\` meshes (mostly rocks and ice: no sway) | 367 | 30,326 | `terrain_bm_icelayer_01` 948, `terrain_rock_wg_17` 746 |

So about 46,600 placements (29% of every exterior reference) are plants that would move in a real wind or current,
and 18,000 of them are kelp: the sea floor off every coast is a still forest today.

## Proposal

**V1. A sway weight baked into the vertices at load.** For meshes on a sway list, write a per-vertex weight into a
spare attribute before object paging merges them: `w = smoothstep(0, 1, (z - zMin) / (zMax - zMin))^1.5`
(the trunk base and the roots never move, the canopy and blade tips move most), plus a class id (tree, grass, kelp,
lily). The merge keeps the attribute (all merged geometries of one state set carry it).

**V2. A vertex-shader sway.** In the object vertex shader, for geometries that carry the attribute:
`offset.xy = windDir * (sin(t * f + phase) * a1 + sin(t * 2.3 f + phase * 1.7) * a2) * w * strength`, with `phase` from
the vertex's world xy (so neighbours do not move in lockstep), `strength` from the weather's wind speed (the same value
the groundcover and clouds use) and the class:

| class | amplitude at the tip (units) | frequency | notes |
|---|---|---|---|
| tree (canopy) | 6-12 by wind | 0.4 Hz | the trunk stays put (weight 0 below a third of the height) |
| grass, reeds | 4-10 | 1.2 Hz | the most visible; ash grass in an ash storm bends hard |
| kelp | 8 | 0.25 Hz, not wind | an underwater current: always on, its own direction per cell |
| lily pads | 1 | 0.3 Hz | a slow bob, vertical only |

The **shadow pass** uses the same displacement (`shadowcasting.vert`), so tree shadows flicker with the canopy, the
cue that sells it most on the ground.

**V3. Distance fade.** The amplitude fades to 0 between 3000 and 4000 units, where the eye cannot see a few units of
motion and the merged far chunks do not need the attribute evaluated.

**V4. Data, not code, for the list.** The sway list is an entry kind in the mesh-fix list (`meshfixes.yaml`, the
`components/nif/meshfixes.cpp` loader that OT3-1075 extends): `sway: tree|grass|kelp|lily` per mesh path or glob
(`f/flora_kelp_*`, `x/flora_ashtree_*`, `f/flora_bc_grass_*`), so a mesh that looks wrong is fixed in the YAML.

## How-to

Files: `openmw/components/nif/meshfixes.cpp` and `files/data/meshfixes/meshfixes.yaml` (the `sway:` kind),
`openmw/components/nifosg/nifloader.cpp` (where a mesh fix entry is applied to the built geometry),
`fsroot/resources/shaders/compatibility/objects.vert` and `shadowcasting.vert` (and the `openmw/files/shaders/`
mirrors), `openmw/components/shader/shadervisitor.cpp` (the define from the attribute's presence),
`openmw/components/sceneutil/optimizer.cpp` / the object-paging merge (`apps/openmw/mwrender/objectpaging.cpp`) to keep
the attribute, `wasm-build/webgpu/permutations.mjs`, `play/index.html`.

1. **Data.** `sway:` entries in `meshfixes.yaml` for the 77 tree and 74 small-plant statics (generate the first list
   from the ESM count above: the STAT ids and their models; review by eye: some `f\` "flora" are dead stumps).
2. **Bake.** In the loader, for a matched mesh, add `texcoord 6` (vec2: weight, class id / 4) per vertex to every
   `osg::Geometry` (weight from the mesh's own bound; a skinned or animated mesh is skipped). gtest in
   `wasm-build/nif-hosttest`: `flora_ashtree_04.nif` from `play/mwdata` (skip when absent) gets weights 0 at its lowest
   vertex and 1 at its highest, and the array length equals the vertex count.
3. **Merge.** Check that object paging's merge (`objectpaging.cpp` and `SceneUtil::Optimizer`'s
   `MergeGeometryVisitor`) carries texcoord 6 through; where it drops geometry-specific arrays, keep arrays present
   on all merged members. gtest: merging two swayed geometries keeps the attribute.
4. **Shader.** `ShaderVisitor` sets `@windSway` when the geometry has texcoord 6 (as it does for other array-driven
   defines); `objects.vert` and `shadowcasting.vert` add the V2 offset under it, using `osg_SimulationTime`, the shared
   `windSpeed` uniform (already on the root for groundcover) and a `windDir` uniform (the clouds' direction from
   `sky.cpp:627`); world xy for the phase from `osg_ViewMatrixInverse * gl_ModelViewMatrix * gl_Vertex`. V3's fade by
   the eye distance.
5. **Settings.** `[Shaders] web wind sway` low false (vertex cost on iGPUs, and low draws fewer statics anyway), mid
   true, high true; page `?sway=0`.
6. **WebGPU.** The `windSway=1` permutations of the objects and shadow-casting programs in `permutations.mjs`, WGSL
   regenerated, `server/test/webgpu-wgsl.test.ts`.
7. **Frames.** s990 views `isles-trees`, `isles-paddy` and a Bitter Coast view, two shots 0.5 s apart, `?sway=0`
   against the default: with sway, pixels change only on plants (a diff mask: buildings and terrain identical, plants
   not); the same at Ascadian Isles in an Ashstorm (`setweather`) for strength; a dock view looking down at kelp in
   clear water; s989 frame cost in the Ascadian Isles on both renderers; s993 (shadow swim) must not flag the swaying
   shadows as swim (add the plant mask to its exclusions if it does).

**Cost per tier:** low: off. Mid and high: about 20 ALU per vertex on plant meshes in both the main and the shadow
pass (a few tens of thousands of plant vertices near the player: well under 0.1 ms), 8 bytes per plant vertex of
memory (a few MB at most), no CPU cost after load, download 0. **Needs:** engine rebake (loader, shaders, merge) and
the WG5 regeneration; no peer rebuild (the peer renders nothing and its collision is untouched: sway is visual only).
