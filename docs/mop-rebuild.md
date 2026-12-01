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
3. Decide the rest of the 77 flora meshes with leaf cards and no collision node (31, mostly all-leaf:
   heather, grass tufts, shrubs; a few whose cards are unnamed or share a stem's name): today they
   collide whole, as in vanilla Morrowind; dropping their collision entirely is a gameplay change
   for the maintainer.

## Not done (candidates)

- **Custom foliage normals** (MOP's tree normals): a load-time option that bends each leaf card's
  normals toward "away from the canopy centre" so the cards shade like a volume. Visual only; needs
  a look check per tree. Would be a fourth fix kind or a cleanup rule behind its own switch, off by
  default.
- **Tree RootCollisionNode accuracy:** vanilla trees mostly have a collision node, sometimes crude
  (boxes into the canopy). An automated check would compare each collision subtree's bounds with the
  opaque trunk's and list the outliers for hand entries; not measured yet.
- **Merging across separate parent groups:** mesh-cost's draw count is a lower bound because the
  optimizer only merges geometry inside one group (MergeGroupsVisitor joins adjacent groups with one
  shared state set). A load-time pass that pushes identical node properties down so the groups
  collapse could win more draws on multi-node statics; measure first with a faithful model.
- **MOP's named meshes:** read the live readme by hand and file the ones we can reproduce as hand
  entries.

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
- s1350 (harness, MEASURE_ON=1): the before/after on s990's flora views, with the NIF error assert.

## Rebake

The alpha block and the engine's `collision: none` support live in `openmw.data` and the engine
binary: an **engine rebake** is needed before s1350 means anything, and a **peer rebuild** for the
peer to honour `[engine] meshCollisionFixes` (the server code and the peer's engine both changed).
