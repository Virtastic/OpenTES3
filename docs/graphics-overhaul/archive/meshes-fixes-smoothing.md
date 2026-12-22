> Superseded in part (pass 82): OT3-1130 was Cancelled as a duplicate of OT3-1131, which the maintainer re-scoped on 2026-12-01 to 'rebuild the Optimization Patch ourselves'. The hand-fix batches this note proposes continue there (parts 1-2 committed: alpha pass, flora collision, cross-parent merge, broken-mesh detector with repair, foliage normals, tree-collision report). The note stands as background for OT3-1131.

# Meshes: broken vanilla meshes, the hand fixes, and smoothing

Area: meshes. Tickets: OT3-214 (hand-fix list, first batch of 70), OT3-210 (load-time cleanup),
OT3-1015 (duplicate triangles), OT3-964 (alpha entries). Priority: **P1** (the 58 missing-texture
meshes: the texture-remap kind), **P2** (next hand-fix batches), **P3** (load-time smoothing).

## Current state

- **No replacement NIFs ship.** Fixes are data applied at load: `Nif::MeshFixList` reads
  `meshfixes/meshfixes.yaml` (from `openmw/files/data`, baked into `openmw.data`) and
  `NifFileManager` applies it, keyed by each retail file's hash (120c6691). Kinds: per-vertex moves,
  drop-triangle, `alpha: test` (OT3-964). 110 meshes, 56 KB, parses in ~13 ms once
  (`docs/MESH-FIXES.md`).
- **Load-time cleanup** (OT3-210, `[Models] mesh cleanup = true`): degenerate triangles, empty
  shapes/nodes, repeated properties; OT3-1015 drops the later copy of a triangle listed twice (1165
  triangles in 209 meshes). It feeds collision too, so browser and peer must agree; the server
  decides it in multiplayer.
- **First hand-fix batch** (OT3-214, 886c73fb): 70 placed models with hairline seams on flat faces
  (welded by moving the far edge's ends, < 1 unit) or z-fighting duplicate faces.
- **The scan** (`server/tools/scan-meshes.py`, 7319 NIFs): 58 meshes reference a texture that is in
  no BSA (the engine draws its checker texture), 2 have NaN vertices (`greatbonewalker`,
  `xgreatbonewalker`), 60 degenerate (already dropped), normals clean (no zero, non-unit or flipped
  normals). `docs/MESH-FIXES.md`: "the texture remap kind is not in that loader ... Until then,
  nothing ships."

## Improvement 1 (P1): the texture-remap entry kind, and the 58 missing textures

Add `texture: {from: <name>, to: <name>}` to the fix list (the same hash-keyed lookup, applied to
`NiSourceTexture` file names at load), and write the 58 entries `docs/MESH-FIXES.md` already
proposes. Then the checkerboard disappears from those models. The NaN bonewalker shape: a
drop-shape or vertex entry. **Cost:** 1-2 days (loader kind + gtest in
`wasm-build/nif-hosttest`, entries). **Risk:** none for multiplayer (collision untouched).
**Needs:** engine rebake. **Licence:** none: we ship names, not data.

## Improvement 2 (P2): next batches, guided by MOP's list

Morrowind Optimization Patch (MOP) and Patch for Purists document hundreds of vanilla mesh defects
(seams, wrong normals, floating parts, z-fighting). We cannot ship their NIFs without permission
(see `upstream-openmw-community.md`), but their changelogs name the meshes and the defects: a
**reading list**. For each, the `server/tools/scan-meshes.py` / `mesh-cost.mjs` checks can confirm the
defect in the retail file and generate a vertex/triangle entry. Continue in batches of ~50, each
checked by eye with an s990-style still. **Cost:** ~1 week per batch.

## Improvement 3 (P3): smoothing at load

Vanilla meshes split vertices at every UV seam and often at edges that should be smooth, giving
faceted lighting that per-pixel lighting makes *more* visible (the "Properly Smoothed Meshes"
community fix addresses exactly this, by hand). A load-time pass could weld vertices that share a
position and whose normals differ by less than a crease angle (say 50-60 degrees), averaging their
normals while keeping UVs and colours separate (normals only, so no topology change and collision is
untouched). It is cheap (a hash of positions per shape) and needs no asset. Risk: some hard edges
are intentional (architecture corners are usually > 60 degrees, so kept); a wrong crease angle
softens a box. Gate it behind a setting, A/B on a set of architecture and creature meshes.
**Cost:** 3-5 days + look review. **Needs:** engine rebake. Multiplayer: none (normals are render
only; the peer does not need it).

## Not proposed

Replacing vanilla meshes with community high-poly packs: download size per player, licences, and
"the look must stay Morrowind".

## How-to

Order: M1 (loader kind + 58 entries, one rebake) -> M2 (batches of hand fixes, data only, each batch one rebake) ->
M3 (smoothing, behind a setting, after a look call). Every step is data or C++ in the engine; no shader, so no WG5
regeneration; no peer rebuild (render-only changes; the peer renders nothing).

### M1 (P1): the texture-remap fix kind and the 58 missing-texture meshes

Files: `openmw/components/nif/meshfixes.hpp` (`struct MeshFix`), `openmw/components/nif/meshfixes.cpp`
(`MeshFixList::parse` :227-305, `applyMeshFixes` :314), `openmw/files/data/meshfixes/meshfixes.yaml` (format comment at
the top), `server/tools/mesh-cost.mjs` (the generated blocks), `openmw/apps/components_tests/nif/testmeshfixes.cpp`,
`wasm-build/nif-hosttest/stubs.cpp`.

1. **Format.** A fix of its own, no shape needed: `- texture: {from: TX_C_C_shirtcom03.bmp, to: tx_c_c_shirtcom04.dds}`;
   `to: ""` drops the slot (the `test skull.psd` row). Parse it beside `alpha:` (:259): reject `texture` with `vertex`,
   `drop_triangle`, `alpha` or `threshold`, require `from`; store `std::optional<std::pair<std::string,std::string>>
   mTexture` in `MeshFix`. Document it in the yaml's FORMAT comment.
2. **Apply.** In `applyMeshFixes`, after the hash check: for every `RC_NiSourceTexture` record whose `mFile` basename
   equals `from` (case-insensitive, `\` and `/` alike), set `mFile = to` (or clear the `NiTexturingProperty` slot that
   references it when `to` is empty), counting applied/skipped like the other kinds. The loader's later
   `Misc::ResourceHelpers::correctTexturePath` adds `textures\` and maps the extension, so `to` is the bare name.
   It runs only while `[Models] mesh cleanup` is on (`niffilemanager.cpp:61`), as every fix does.
3. **Entries.** A third generated block in the yaml (`# BEGIN texture remaps` / `# END`), written by a new
   `--texture-fixes` switch of `server/tools/mesh-cost.mjs` (mirroring `--alpha-fixes`): one entry per row of
   `docs/MESH-FIXES.md`'s missing-texture table, keyed by the retail file's hash, names only. The two NaN
   bonewalker shapes need no new kind: `vertex` entries with `position` in the hand block.
4. **Before/after switch.** `[Models] mesh fix textures` (bool, default true) in `components/settings/categories/
   models.hpp` beside `mMeshFixAlpha` (:16), `settings-default.cfg`, a static like `setMeshFixAlpha`
   (`niffilemanager.hpp:52`, set in `engine.cpp:1013`), and `?meshtex=0|1` in `play/streamfs.js` `engineOpts`
   (:1048-1060, next to `?meshalpha`).

Tests:
- gtest in `testmeshfixes.cpp`: parse accepts `texture: {from, to}` and rejects it with `vertex`; apply renames a
  matching `NiSourceTexture` whatever its case and slash style, leaves the others, skips on a hash mismatch, and an
  empty `to` leaves no slot pointing at the missing name. Add an `NiSourceTexture` vtable stub to `stubs.cpp` if the
  link asks for it. `ci/capped.sh 4 -- bash wasm-build/nif-hosttest/run.sh`.
- Harness: the 58 names produce `Error loading textures/...` lines in a retail boot's console today. Run s990 with a
  new look-ab ticket (`wasm-build/look-ab.mjs` TICKETS, `SETTING_OF.meshtex: ['Models','mesh fix textures', ...]`,
  `server/test/lookab.test.ts` checks the page writes it) with two views on placed copies of
  `terrain_rock_ma_01.nif` and `ex_cave_ash00.nif` (read their reference positions from the masters as
  `SPOTS.hill` was picked) and variants `high-meshtex0` / `high-base`. Pass: no checker texture in the after shots,
  and zero `Error loading` lines for the 58 names in the after boot's console. Interiors (the Redoran
  `in_r_s_int_*` rows) are checked by s1280's door path or by eye.

Cost, all tiers: frame 0, GPU 0 (the fallback texture was bound anyway), +~6 KB of yaml in `openmw.data`, ~1 ms more
parse. Needs: engine rebake (C++ and the yaml). Licence: none (names only).

### M2 (P2): the next hand-fix batches

Per batch of ~50: (1) take candidates from the MOP and Patch for Purists changelogs (read only; nothing is copied),
(2) confirm each defect in the retail file with `server/tools/scan-meshes.py` / `mesh-cost.mjs`, (3) write vertex or
`drop_triangle` entries into the hand block (`--hand-fixes`), keyed by hash, with the reason in
`docs/MESH-HANDFIX.md`, (4) add one s990 view per mesh family (look-ab.mjs VIEWS, absolute poses) and run
`MEASURE_LOOK_TICKETS=<id>` before/after (`?meshcleanup=0` is the before), (5) the gtest suite as is. Cost per tier: 0
frame, 0 memory; a few KB of yaml. Engine rebake per batch; batch several into one bake.

### M3 (P3): smoothing at load

Files: `openmw/components/nif/cleanup.cpp` / `cleanup.hpp` (`cleanupFile`), `CleanupStats` (+`mSmoothedVertices`),
`openmw/apps/components_tests/nif/testcleanup.cpp`, `niffilemanager.cpp:75` (the call).

1. `smoothNormals(NiTriShapeData&, float creaseDeg)`: hash vertices by position (quantised to 1/64 unit), and within a
   group average the normals whose pairwise angle is below the crease, keeping UVs, colours and topology. Normals
   only: collision is untouched (the peer can run it or not).
2. Setting `[Models] web smooth normals` (float degrees, 0 = off) in `models.hpp` and `settings-default.cfg`; a static
   in `NifFileManager` as for the alpha fixes; page TIER column `smooth`: low 0, mid 55, high 55; `?smooth=N` for A/B.
   Off for skinned meshes in the first round (their seams are body-part joins).
3. Tests: gtests in `testcleanup.cpp`: a cube stays faceted at 55 deg, a cylinder's UV seam gets one normal, UVs and
   colours unchanged, triangle count unchanged. Harness: a look-ab ticket with views street, ground, hill-isles and an
   interior-free creature pose, variants `?smooth=0` / default, judged by a person; s989 parity unchanged.

Cost: load time only (a hash per shape: < 1 ms for a typical model, measure on the s850 boot marks when it runs);
frame 0; memory 0. Engine rebake.
