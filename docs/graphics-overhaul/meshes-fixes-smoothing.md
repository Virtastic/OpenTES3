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
