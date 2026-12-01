# Our rebuild of the Morrowind Optimization Patch (OT3-1131)

The maintainer (2026-12-01): "for optimization patch examine it and build it out for our version of
the game we run in browser so you need to rebuild it". So OpenTES3 does **not** host MOP's files.
We read what MOP fixes, then apply the same classes of fix ourselves, with our own code, to the
player's own retail meshes when they load, tuned for the web renderer (WebGL2 and WebGPU) and
applied identically on the sim peer where collision is involved.

## Credit

The fix list below follows the **Morrowind Optimization Patch** (Nexus mod 45384) by **Remiros and
Greatness7**, with contributions from Melchior Dahrk, Hemaris and the others its page names. Its
readme is the inspiration and the checklist for this work. No MOP file, mesh, or data is copied,
shipped or derived from: every fix here is computed from the player's own retail files by
`server/tools/mesh-cost.mjs` and applied by the engine at load. The credit is also in `NOTICE`.

Sources read (the Nexus and ModDB pages refuse automated fetches, so their text came from search
engine quotations and the mod lists): modding-openmw.com's MOP page ("Greatly improves performance
and fixes some mesh errors", "Fully Working" on OpenMW), the Nexus description as quoted (alpha
testing instead of alpha blending on flora, NiTriShapes stripped to a minimum, a less bloated mesh
structure, shading errors fixed, custom vertex normals on most trees and flora, new and more
accurate collision for most trees), and OT3-1065's research note
(`meshes-mop-served-mod.md` on ot3-fan-gfx1065b, copied into the OT3-1131 description).

## How fixes reach the game

| layer | where | decided by | reaches |
|---|---|---|---|
| load-time cleanup (OT3-210, OT3-1015) | `components/nif/cleanup.cpp`, run by `NifFileManager::get` on every parsed NIF | `[Models] mesh cleanup`; server `[engine] meshCleanup` (on) | renderer and collision, browser and peer alike |
| the mesh fix list | `openmw/files/data/meshfixes/meshfixes.yaml` (baked into `openmw.data` and the peer image), `components/nif/meshfixes.cpp` | each entry keyed by the retail file's hash, so a mod's replacement is left alone | as each kind says below |
| geometry merging | `SceneUtil::Optimizer` (FLATTEN_STATIC_TRANSFORMS, REMOVE_REDUNDANT_NODES, MERGE_GEOMETRY, SHARE_DUPLICATE_STATE) in `SceneManager::getTemplate` | always (not for x*.nif, base_anim, skin, vfx_pattern) | renderer |
| texture atlas (OT3-211, OT3-1069) | `SceneUtil::atlasTextures`, before the optimizer | `[Models] texture atlas` (on; the peer off) | renderer |
| the generator | `server/tools/mesh-cost.mjs` (reads the BSAs and masters, writes the generated blocks of the fix list and `docs/MESH-HANDFIX.md`) | run by hand, checked by the retail tests | build time |

Fix list kinds: `vertex`/`drop_triangle` (hand fixes, OT3-214, under mesh cleanup), `alpha: test`
(OT3-964, visual only, `[Models] mesh fix alpha`, `?meshalpha=0`), `texture` remaps (OT3-1075),
and new here **`collision: none`** (OT3-1131, `[Models] mesh fix collision`, server-decided).

## MOP's fix classes against our pipeline

Numbers are measured on the retail Morrowind + Tribunal + Bloodmoon BSAs (7319 NIFs, 4766 placed
models, 341646 CELL references) with `mesh-cost.mjs` on 2026-12-01.

| MOP class | retail meshes it touches | what we had | what OT3-1131 adds | state |
|---|---|---|---|---|
| **Shape merging, draw reduction** | top 100 placed models: 408662 world draw calls as loaded (mesh-cost's model of the optimizer) | the OSG optimizer merges static shapes of equal state at load; OT3-964's alpha test on 40 meshes (-> 301328); the atlas (-> 167729) | the alpha pass on every placed world mesh (below), so the flora it reaches merges too | done |
| **Blended flora -> alpha test** | 231 NIFs have sorted blended shapes on binary alpha; 175 of them are placed world meshes | 40 (OT3-964: the meshes of the two top-100 tables) | **135 more** (OT3-1131 alpha block): the Bitter Coast ferns, lichens, bittergreen, kanet, hackle-lo, tree_wg_06, tree_04, tapestries, banners, overhangs, shack awnings, Ashlander tent banners. 7332 placements, their world draws 36667 -> 26479. Creatures, body parts, hair, armour, the cursor and spell effects are left out (seen close up or animated; MOP leaves them alone too) | done, on by default (same switch as OT3-964) |
| **Wasted nodes and controllers** | 60 meshes with degenerate triangles, 209 with repeated ones (1165 tris), 8198 exact duplicate vertices over all NIFs; controllers that keep a placed STAT from merging: 1 (`ex_vivec_p_water_01`, a real UV animation) | cleanup drops degenerate and repeated triangles, empty shapes, empty unnamed leaf nodes, properties repeated from an ancestor; the optimizer removes redundant groups | nothing: on the vanilla statics no do-nothing controller blocks a merge, so MOP's controller stripping has no draw to win here | covered |
| **Broken normals and seams** | zero/non-unit normals: 0; normals against the winding: 0; hairline seams on flat faces: 92 in 70 placed meshes; z-fighting duplicate faces: 74 | OT3-214's generated hand-fix block welds the seams and drops the z-fighting faces | nothing new. MOP's *custom vertex normals on trees and flora* are an artistic choice (normals bent outward from the canopy so cards shade like a volume), not a broken-data fix | covered; custom foliage normals: candidate, below |
| **More accurate tree and rock collision** | 2861 placed colliding models have a RootCollisionNode, 1041 do not; 253 of those 1041 carry alpha (leaf, fringe) shapes, 22825 placements; 77 of them are flora | none: a model without a RootCollisionNode collides with all its render geometry | **the flora collision pass** (OT3-1131 collision block): the leaf cards of 43 flora meshes (7968 placements, 4416 tris) leave the collision while their opaque stems keep it; the three Bitter Coast lily pads are excluded (the pad *is* the card players stand on). Behind `[engine] meshCollisionFixes`, **off** | done, off by default (needs a sweep and a navmesh template, below) |
| **UV and texture bugs** | 58 meshes name 45 textures no BSA holds; 2 meshes have NaN UVs; 286 meshes have UVs beyond +-32 (tiling water, sky and wall strips: intentional) | OT3-1075 remaps every missing texture to the nearest vanilla one; the two NaN UV sets are fixed by hand entries | nothing new | covered |
| **Named broken-mesh list** | MOP's readme names individual vanilla meshes it rebuilt; that list could not be fetched (403) | the fix list takes hand entries outside the generated blocks, keyed by hash | nothing new; the workflow for one named mesh is a hand entry (`docs/MESH-FIXES.md`) | open: read the list by hand from the live readme, file each one we can reproduce |

## What OT3-1131 changes

### 1. The alpha pass over every placed world mesh (on)

`node tools/mesh-cost.mjs --data-dir <Data Files> --mop-fixes ../openmw/files/data/meshfixes/meshfixes.yaml`
rewrites the block `OT3-1131 alpha fixes (every mesh)`. The rule is OT3-964's, unchanged: a sorted
blended shape whose base texture is DXT1, or DXT3/5 with under 10% partial texels, with no
material, vertex or animated alpha and not skinned or controlled, draws with an alpha test (GREATER
128) instead; a mesh with soft blended shapes too names only its binary ones. The selection is new:
every mesh a CELL reference places that is not a creature, less OT3-964's block and the
`alpha-exclude:` lines. The switch is the same one (`[Models] mesh fix alpha`, `?meshalpha=0`), and
it is visual only: the browsers may differ from the peer.

Browser cost: none at runtime beyond the list's parse (323 meshes, 126 KB, about 30 ms once, at the
first NIF load, host -O1). Frame: fewer draw calls, no depth sort for those shapes. Look: a leaf's
one-texel soft fringe becomes a cut edge (the scene renders single-sample on the web, so no
alpha-to-coverage). Proof to run: s1350.

### 2. The flora collision pass (off until proven)

The block `OT3-1131 collision fixes`, from the same command. For each placed `flora_*` model of a
colliding type (STAT, ACTI, DOOR, CONT, LIGH) with no RootCollisionNode: the shapes drawn with an
alpha property (blending or testing on) are its leaf cards; when at least one opaque shape still
collides, each leaf card is named in a `{collision: none, shape: <name>}` entry. A name an opaque
shape shares is never listed (the engine matches by name); an unnamed card stays colliding. At load,
with `[Models] mesh fix collision` on, `applyMeshFixes` sets `NiGeometry::mNoCollision` on every
geometry of the name and `NifBullet::BulletNifLoader::handleGeometry` skips it; the renderer reads
nothing from the flag.

The switch is the server's: `[engine] meshCollisionFixes` (default false) goes into the peer's
`settings.cfg` (`buildPeerSettings`) and to every browser as `engine.meshCollisionFixes` in
`mwdata-mods.json`, which the page writes over `?meshcollision=` (that URL switch is for single
player). A player whose page could not read the value keeps the engine default, off, which is the
server default too.

Activation is unaffected: OpenMW picks the object under the crosshair by a rendering ray cast, not
the physics shape, so a harvestable plant (the `o/flora_*` containers) is still activated by its
leaves.

**Before turning it on in a world:**

1. A sweep with it on (`meshCollisionFixes = true` in the harness world config) that walks the
   Bitter Coast and the Ascadian Isles paddies: s1350's views plus a walk through a fern bank; the
   peer's log must show no new `stuck` or path-failure lines near the changed flora.
2. **The navmesh template.** OpenMW keys each cached navmesh tile by the serialized collision input
   of that tile, so with the switch on every tile with one of the 7968 changed placements misses
   the template and is rebuilt on first use (correct, CPU on the peer). Either accept that warm-up
   or rebuild the template with the switch on: `wasm-build/make-navmesh-template.sh` runs the peer
   image with a generated `openmw.cfg`; give that run a `settings.cfg` with `[Models] mesh fix
   collision = true` (the same line `buildPeerSettings` writes), then point `[simPeer]
   navmeshTemplate` at the result. `navmeshtool` and `bulletobjecttool` read the same setting.
3. The rest of the 77 flora meshes with leaf cards and no collision node (31, mostly all-leaf:
   heather, grass tufts, shrubs; a few whose cards are unnamed or share a stem's name) **keep
   vanilla whole-mesh collision**. Decided 2026-12-01 (coordinator, on the maintainer's delegation):
   heather, grass tufts and shrubs are not changed; the collision pass only ever takes leaf cards
   out where opaque stems still collide.

### 3. Shapes under separate parent nodes: the node collapse (on)

MOP's "less bloated mesh structure". Measured first with a faithful model of the optimizer
(`server/tools/mop-merge.mjs` `osgDraws`, run by `node tools/mesh-cost.mjs --data-dir <Data Files>
--merge-survey`): MERGE_GEOMETRY merges the Geometry children of ONE osg group; REMOVE_REDUNDANT_NODES
drops a static group with no state set and no reserved name, and MergeGroupsVisitor joins sibling
groups of one (shared) state set. A NiNode with a node-level property (texturing, z-buffer, stencil,
wireframe, fog: `NifOsg::Loader::handleProperty`) becomes a group with a state set that stays.

What the model says, over every placed world model (4682 models, 340289 CELL references, draws per
copy x placements, the alpha fixes on):

| | mesh-cost's whole-file model (a lower bound) | faithful, today | faithful, after the collapse |
|---|---:|---:|---:|
| no atlas | 876192 | 876171 | 876171 |
| texture atlas on (the browser default) | 479789 | 486496 | **480073** (-6423, -1.3%) |

- **Without the atlas there is nothing to win**: shapes of equal effective state under separate
  parents already meet (the parents are removed as redundant, or merged as equal-state siblings);
  shapes under nodes with different node-level state differ in state anyway. MOP's draw reduction on
  this axis is what our optimizer already does at load.
- **With the atlas there is**: `SceneUtil::atlasTextures` packs the base textures of sibling shape
  groups of ONE parent (it runs before the optimizer), so shapes of different textures under separate
  parents never share an atlas, and a mesh whose same-texture shapes sit under several parents can
  draw MORE with the atlas than without (the model: `in_de_shipwreck_top` 22 -> 42, the Raven Rock
  colony houses, the Dunmer ships). After the collapse they are siblings and pack together.
- Where it shows: Raven Rock (-25,19) 686 -> 400 draws, (-24,19) 662 -> 383 (about -42%), Raven
  Rock's bar 560 -> 467; the Solstheim belladonna wilderness (-18,23) 332 -> 242; Vos 523 -> 459;
  the marshmerrow of the Bitter Coast and Ascadian Isles (1505 placements, 2 -> 1 a copy), gold
  kanet, the Ascadian trees. Mainland towns barely move (Balmora 756 -> 753, Seyda Neen 1020 ->
  993). At about 8 us of CPU per draw, Raven Rock's -280 draws are about 2 ms a frame there. (Cell
  numbers count every reference of the three masters in the cell, edits not followed, nothing
  culled: an estimate of what is in view, not a frame.)

The pass: `Nif::collapseStaticNodes` (`components/nif/cleanup.cpp`), run last in `cleanupFile`
behind `[Models] mesh merge nodes` (on; the page's `?meshmerge=0` for the before/after), so the
browsers and the peer load the same tree. Bottom up, a plain NiNode collapses into its plain NiNode
parent when the file has no controller, skin, particles or dynamic effect; it is not a root, has one
parent, no extra data, controller, effects, collision object, is not a bone or hidden, not inside a
RootCollisionNode, and its name is not one the engine looks up (the optimizer's reserved names,
"Bounding Box"); every child is a NiTriShape/NiTriStrips only it holds; and no child carries a
different record of a node-level property type it carries (osg would combine the two state sets unit
by unit). Its children take its place in order, its properties go in front of each child's of the
types the child lacks (nearest still wins), and each child's transform becomes child x node.

**Collision stays bit-identical.** NifBullet composes a shape's transform as `shape x parent x
grandparent ...` with `osg::Matrixf::operator*=`, left to right. The collapse multiplies child x node
exactly as `Matrix_implementation::postMult` does (each element added term by term in float) and
stores the product with scale 1, so `NiTransform::toMatrix()` returns it bit for bit; leaf-only
children and the bottom-up order keep the multiplication order. The peer's collision, and the navmesh
template keyed by it, are unchanged; the compound shape's children keep their order. Proven by
`NifCollapseTest.collisionTransformsStayBitIdentical` (against OSG's own `Matrixf`, linked from
`deps/src/osg`; it fails if the sum is associated differently) and, on every one of the 287 retail
models the collapse changes, by `mopmerge.test.ts` (the JS twin, every drawn shape's composed matrix
compared as bits).

287 placed models change, 4322 nodes go. Measure: s1350 now boots a third page, `?meshmerge=0`, and
diffs it against the default page at its views plus `rr-colony` (Raven Rock, north up the colony):
`glDrawsDelta` > 0 there is what the collapse saves.

### 4. Broken vanilla meshes, found by our own tool (on)

MOP's named list could not be fetched, so `server/tools/mop-broken.mjs` (`node tools/mesh-cost.mjs
--data-dir <Data Files> --broken-survey`) looks for the defect classes over every NIF of the three
BSAs (7319), and `Nif::repairGeometry` (`components/nif/cleanup.cpp`, run in `cleanupFile` behind
`[Models] mesh repair`, on; the page's `?meshrepair=0`) repairs them generically at load. The JS
twin (`repairPlan`) uses the same rules, expressions and order, in double.

| class | found (meshes / items) | placed meshes (placements) | repaired at load (meshes / items, placements) |
|---|---:|---:|---|
| inverted vertex normal (points > 120 deg away from the faces that use it) | 797 / 4587 | 536 (25855) | 530 / 2436 (19362): every static NiTriShape with no alpha property in effect; the normal becomes the mean of its faces' unit normals. Collision never reads normals. Most placed: `contain_com_sack_02`, the ash trees (`flora_ashtree_04..07`, 9-67 a copy), the Bitter Coast lilypads, `furn_bone_rib_01` |
| hairline seam (an edge modelled twice, ends under 0.01 u apart, not together) | 544 / 7143 vertices | 288 (8349) | 180 / 2111 (2722): welded onto the lowest vertex of each group, on shapes the collision does not read. Most placed: `contain_chest10`, `in_dwrv_corr2_00`, `in_strong_vaultdoor00`, `in_moldcave_doorway00`, `contain_corpse20`. 0.02-1 u seams on flat faces were OT3-214's hand fixes already |
| sliver triangle (three distinct corners on one line) | 33 / 345 | 5 (67) | 1 / 1 (`ex_mh_building_03`): the rest are in skinned creatures and armour or in shapes the collision reads, left alone |
| NaN / zero / non-unit normal | 0 | 0 | - |
| blending or an alpha test on a texture with no transparent texel (DXT1 without a punch-through block, or no alpha channel) | 0 | 0 | - |
| blend mode out of range | 0 | 0 | - |
| missing texture | 58 / 85 names | 0 | OT3-1075's remap block covers every one |

Why only some: a repair that moves a vertex or drops a triangle is applied only where the collision
builder does not read the shape (the root has a non-empty RootCollisionNode and the shape is not in
it), so the sim peer's collision and the navmesh template stay exactly as they were. Normals are
collision-free, so they are repaired on every static opaque shape; an alpha-blended or alpha-tested
shape keeps its normals (a foliage card's normals may point away from its face on purpose: the
custom-normal technique below). Files with controllers, skins, particles or lights, skinned shapes
and data shared by several shapes are left alone. Measure: s1350's fourth boot, `?meshrepair=0`
against the default page at its views plus `ash-trees` (an Ashlands stand of the repaired ash
trees): same draws, the picture differs where a corner shaded black.

### 5. Foliage normals on trees and flora (built, off until a look check)

MOP gives most trees and flora custom vertex normals, so the alpha leaf cards shade as one rounded
canopy instead of as flat facets, each lit by its own plane (cards edge-on to the sun go dark, cards
facing it flare). The generic rule, `Nif::foliageNormals` (`components/nif/cleanup.cpp`; JS twin
`server/tools/mop-foliage.mjs`, `mesh-cost.mjs --foliage-survey`): in a flora model (`flora_*`) with
no controller, skin, particles or light, each drawn leaf shape (alpha blending or testing in
effect, its data its own) of three cards or more that form one clump (single linkage at 1.5 median
card diagonals) gets, at each vertex, the normal from the centre of the shape's bounding box through
the vertex. Visual only.

Whether the rule holds was measured before building it: on the retail trees every leaf shape is one
clump, and where a tree splits its canopy into many shapes (the Solstheim pines `flora_tree_bm_*`:
28-43 shapes of 4 cards; `flora_bm_holly_06`: 55) their centres coincide to within a few units, so
each shape's centre is the canopy's. It reaches 44 placed flora models, 4955 placements, 758 leaf
shapes: the Solstheim pines (snow and plain), the shrubs and grasses with one leaf shape, the
Bitter Coast trees `flora_bc_tree_01/02`, the plants. Off by default (`[Models] mesh foliage
normals = false`): it is a look change the maintainer judges. `?meshfoliage=1` shows it; s1350's
fifth boot is that page against the default.

### 6. Tree collision accuracy (a report)

MOP ships "new and more accurate collision for most trees". `server/tools/mop-trees.mjs`
(`mesh-cost.mjs --tree-collision`) compares each placed tree's collision (its RootCollisionNode, or
without one every drawn shape) with its trunk (the drawn shapes with no alpha property), in model
space as NifBullet composes the transforms: **stray** is the distance from each collision vertex
and triangle centre to the nearest trunk triangle (95th percentile and maximum; over 32 u the
collision visibly floats: a box pushed into the canopy or past the bark); **bare** is the share of
the lower trunk (the bottom 40% of its height) farther than 24 u from any collision (bark the player
walks into; over 50% is an outlier).

81 placed tree models; 78 have a collision node. 18 outliers:

| model | placed | stray p95 / max (u) | bare | what |
|---|---:|---:|---:|---|
| `flora_ashtree_01` | 441 | 42.3 / 49.1 | 6% | strays |
| `flora_tree_wg_01` | 213 | 74 / 84.1 | 0 | strays (West Gash) |
| `flora_tree_03` | 194 | 33.3 / 38.1 | 0 | strays |
| `flora_tree_wg_04` | 173 | 35.3 / 44.6 | 39% | strays |
| `flora_tree_ai_06` | 156 | 44.9 / 59.4 | 14% | strays (Ascadian Isles) |
| `flora_bc_tree_03` | 136 | 51.1 / 56.9 | 61% | strays and bare |
| `flora_tree_04` | 114 | 62.3 / 82.6 | 31% | strays |
| `flora_bc_tree_02` | 105 | 16 / 37.1 | 64% | bare |
| `flora_tree_wg_08` | 94 | 46 / 65.8 | 14% | strays |
| `flora_bc_tree_04` | 89 | 33.8 / 56 | 43% | strays |
| `flora_bc_tree_01` | 84 | 13.8 / 19.4 | 64% | bare |
| `flora_bc_tree_05` | 65 | 41 / 60.7 | 31% | strays |
| `flora_tree_gl_02` | 30 | 46.6 / 47.8 | 7% | strays (Grazelands) |
| `flora_tree_mh_01` | 24 | 38.3 / 38.3 | 31% | strays (Mournhold) |
| `flora_treedead_mh_01` | 22 | 38.3 / 38.3 | 2% | strays |
| `flora_tree_gl_09` | 9 | 108 / 117.3 | 29% | strays |
| `flora_bm_treebranch_01` | 8 | 41 / 52.8 | 0 | no collision node: the leaves collide |
| `flora_bm_treebranch_02` | 8 | 39.2 / 50 | 0 | no collision node: the leaves collide |

The other 63 fit (stray p95 under 32 u, bare under 50%): the ash trees 02-07, every Solstheim pine,
the parasols, the Ascadian `flora_tree_ac_*`. Fixing an outlier means new collision geometry for
it, which the fix list cannot express yet (it removes shapes from collision, it does not add any)
and which changes collision, so the navmesh template must be rebuilt with it; filed as its own
ticket (Backlog), nothing changes at runtime here. s1350 has nothing to measure for this step.

## Not done (candidates)

- **Foliage normals on by default:** after the maintainer's look at s1350's `?meshfoliage=1` boot.
- **New collision for the 18 tree outliers** (section 6): a fix kind that adds collision geometry,
  and a navmesh template rebuild in the same release.
- **MOP's named meshes:** read the live readme by hand and file the ones we can reproduce as hand
  entries. Our own detector (section 4) covers the generic classes.
- **Seams and slivers in shapes the collision reads** (the rest of the 7143 seam vertices and 345
  slivers found; most slivers are in skinned creatures and armour): repairing
  them changes collision, so it needs a navmesh template rebuild in the same release; not done.

## Tests

- `server/test/moprebuild.test.ts`: the alpha and collision selection rules, the excludes, the YAML,
  the shipped blocks' shape, and against the retail data (play/mwdata or `OMW_MWDATA`): each block
  is what the tool generates, the two alpha blocks together cover every placed world mesh on binary
  blending, every collision entry names a leaf card of its retail file.
- `openmw/apps/components_tests/nif/testmeshfixes.cpp` (host: `ci/capped.sh 4 -- bash
  wasm-build/nif-hosttest/run.sh`): `collision: none` parses and refuses malformed forms, applies
  only under its switch and to every geometry of the name; the shipped list parses with the new
  entries.
- `server/test/mwdata-serve.test.ts`, `gamedata.test.ts`, `wasm-build/streamfs-engineopts.test.mjs`:
  the switch reaches the peer and every browser.
- `server/test/mopmerge.test.ts`: the faithful optimizer model, the collapse's rules (the JS twin of
  the C++), and on the retail data the survey's totals and bit-identical collision on every changed
  model. `testcleanup.cpp` `NifCollapseTest.*`: the C++ pass (the bit-identical test needs OSG's
  sources at `deps/src/osg`, which `run.sh` compiles with a GLES2 type stub; `OSGSRC=` overrides).
- `server/test/mopbroken.test.ts`: the repair rules on the gtest's own cases (`NifRepairTest`), the
  DXT1 transparency check, and the retail counts of the table in section 4.
- `server/test/mopfoliage.test.ts` and gtest `NifFoliageTest`: the foliage rule on the same cases,
  and on the retail data its reach. `server/test/moptrees.test.ts`: the distance and fit measures,
  and on the retail data the 18 outliers.
- s1350 (harness, MEASURE_ON=1): the before/after on s990's flora views, with the NIF error assert.

## Rebake

The alpha block and the engine's `collision: none` support live in `openmw.data` and the engine
binary: an **engine rebake** is needed before s1350 means anything, and a **peer rebuild** for the
peer to honour `[engine] meshCollisionFixes` (the server code and the peer's engine both changed).
Part 2 (node collapse, geometry repair, foliage normals) is engine C++ in the cleanup pass: an
**engine rebake** (the browsers) and a **peer rebuild** (the peer runs the same cleanup; its
collision is bit-identical by construction, so the navmesh template stays valid). No server code
changed in part 2.
