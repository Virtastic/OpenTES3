# Distant land, distant objects (object paging), LOD and groundcover

Area: meshes / terrain. Tickets: OT3-811 (black distant land, fixed 88b3e8a1), OT3-955 (composite
maps and vertex LOD, decided: keep), OT3-917, OT3-1013. Priority: **P1** (prove OT3-811 stays
fixed on every scene; the s989 run on 1d7e11cf still failed on it), **P2** (distant object LOD
meshes), **P3** (groundcover).

## Current state

- **Terrain:** `distant terrain = true` (quadtree land to the view distance), `vertex lod mod = -1`
  (fewer far vertices), `lod factor = 1.0`; composite maps at the engine defaults (a chunk one cell
  out draws one 512-texel picture of the cell instead of its layers; OT3-955 found `complevel=1`,
  `compres=1024`, `vlod=0` drew the same frame at the same cost, so the defaults stay).
- **OT3-811, the black land:** the composite pass's `osg_ModelViewMatrix` was never set on the web
  and the passes drew with no VAO, so composite maps came out black (8b7f24ac, 88b3e8a1). The s989
  run on wg-1d7e11cf (before the fix) failed every Balmora view: "black land: 2.4-2.9% of the frame
  pure black; composite maps: 58 rendered, 58 read black"; the Balmora rooftops still shows it as a
  black mountain side (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/balmora/webgl2-rooftops.png`).
  The fix is in the live candidate RC 88b3e8a1 (gate passed twice, `docs/GATE-EVIDENCE-V2.md`);
  s989/s1280 keep a `blackLand` detector and `?terraindiag=1` reads every composite map back.
- **Object paging:** `object paging = true`, `active grid = true`, `min size` 0.02/0.01/0.005
  (low/mid/high: smaller objects paged out to the vista on high), `merge factor = 250`. The paged
  chunks are the vanilla meshes merged; there are no LOD meshes, so a distant tree is the full tree
  merged with its neighbours.
- **Groundcover:** none. Retail Morrowind has no groundcover; OpenMW's instanced groundcover needs a
  groundcover plugin (a mod).

## Improvement 1 (P1): keep the black land from coming back

The OT3-811 class of bug (an RTT pass reading an unset uniform or missing VAO) can recur in any
web-only path. s989's `blackLand` check runs on three scenes; add the same detector to s1280's
anchor stills (all six exteriors, three hours) so every draw-up run also proves it. No engine change.

## Improvement 2 (P2): LOD meshes for distant objects, generated at load

Upstream OpenMW pages distant statics using the full meshes, or `_dist`/`_lod` meshes if a mod
provides them (Tamriel Rebuilt and Project Atlas ship some; check `objectpaging.cpp` for the LOD
mesh lookup the fork has). Without assets, a load-time simplifier (quadric edge collapse, e.g.
meshoptimizer's `meshopt_simplify`, MIT) could build a 25-50% LOD of every mesh *as it is merged into
a paging chunk*, cached per mesh in memory. It cuts the triangle count of the vista (high tier pages
much more with min size 0.005) without touching the near field. Trees with alpha cards need care
(simplify the trunk, keep the cards). **Cost:** 1-2 weeks (integration into the paging merge, cache,
a look review at the vista edge). Frame time: GPU vertex cost down at range; the merge itself costs
CPU at chunk build (measure the hitch with s850). Memory: smaller chunk VBOs. **Risk:** visual pops
where LOD changes (hidden by fog beyond 0.75 of the vista). Multiplayer: none. **Needs:** engine
rebake. **Licence:** meshoptimizer is MIT.

## Improvement 3 (P3): groundcover from a licensed grass mod

Grass is the single biggest "modern Morrowind" visual (Aesthesia, Remiros' Groundcover). It needs
a mod's plugin and meshes, hosted by us and streamed to every player, plus the groundcover pass's
cost (instanced, but many instances). It also changes the look away from vanilla, and multiplayer
needs every client to agree on a data set (it is visual only: groundcover has no collision and the
peer can ignore it). Only with the author's written permission and the maintainer's look call; see
`upstream-openmw-community.md` for the licences.

## How-to

### 1. Black land and missing textures checked on every draw-up run (P1)

1. `wasm-build/mp-scenarios/s1280-visual-drawup.mjs`: import `blackLand` and `warningMagenta`
   from `../image-diff.mjs` (:235 and the function after it; both look at the top 78% of the
   frame, above the HUD). After each anchor still (`pass.shot`, ~:273), decode the PNG and record
   `rec.blackLand` / `rec.magenta`; an anchor with `blackLand(...).black` (exact black > 0.5%: no
   rendered scene of record, night included, passes 0.2%) or any magenta pixels FAILS the run
   with the place, hour and share, as s989 does (`renderer-ab.mjs:253-259`).
2. Interiors stay checked too (the Arkngthand anchor is dim, not exact black; if a dungeon anchor
   trips, give `blackLand` a per-place `maxShare` in `drawup.mjs` `PLACES` rather than skipping).
3. Optional, for a black finding: re-run that place with `?terraindiag=1` (the composite readback
   log, ~3062 in `play/index.html`), via the `DRAWUP_QUERY` knob proposed in
   `lighting-dark-to-light-s1280.md`.
4. Test: `server/test/drawup.test.ts` gets a case that a black-land anchor fails and a clean one
   passes (synthetic images, as `server/test/blackland.test.ts` builds them);
   `ci/capped.sh 4 -- npx tsx --test test/drawup.test.ts`.
5. Run: the next s1280 on any bake (`MEASURE_ON=1 SCENARIOS="s1280"`, all six exteriors, three
   hours). **Pass:** every anchor under 0.5% exact black and 0 magenta.
- **Cost:** none for players; harness only (no rebake: the scenario runs from the sweep worktree).

### 2. Generated LOD meshes for paged objects (P2)

1. Vendor meshoptimizer (MIT; only `src/meshoptimizer.h`, `src/simplifier.cpp`,
   `src/allocator.cpp`) under `openmw/extern/meshoptimizer/` with its LICENSE, a target in
   `openmw/extern/CMakeLists.txt` (next to `add_subdirectory(smhasher)`, :189) linked into
   `components`. No `deps/wasm64` rebuild.
2. New `openmw/components/sceneutil/lodsimplify.{hpp,cpp}`: given a template node, copy it and run
   `meshopt_simplify` on every `osg::Geometry` with > 64 triangles to a target ratio (0.5 at lod 1,
   0.25 at lod 2+), error bound ~1% of the bound radius, `meshopt_SimplifyLockBorder` so seams of
   split meshes hold; skip geometry with alpha test/blend (leaf cards: keep them whole) and anything
   carrying a RigGeometry or an update callback.
3. Hook: `openmw/apps/openmw/mwrender/objectpaging.cpp`, the `!activeGrid` branch that resolves a
   LOD name (:766-780, `Misc::ResourceHelpers::getLODMeshName`, which tries `_dist_<lod>` then
   `_dist` for Morrowind ESMs, `components/misc/resourcehelpers.cpp:301`): when no `_dist` mesh
   exists and the setting is on, take `getSimplifiedTemplate(model, lod)` instead of
   `mSceneManager->getTemplate(model)` (:782), cached in a map beside `mLODNameCache` (same mutex).
   A modder's real `_dist` mesh still wins.
4. Setting `[Terrain] web generated lod = false` (`settings-default.cfg` +
   `categories/terrain.hpp`); page `?genlod=0|1` beside `?merge=` (~3036).
5. Tests: a host test of `lodsimplify` on a fixture (triangle count down, bound unchanged within
   1%, alpha geometry untouched), compiled like `server/test/webgpu-logic.test.ts` does;
   `webgfxsettings.test.ts`.
6. Harness: s990 with `genlod` in `SETTING_OF`, views `inland`, `hill-coast`, `hill-isles`
   (`high-base` vs `high-genlod {genlod:1}`, both with `?glcount=1` for the draw count);
   s989 `MEASURE_AB_QUERY=genlod=1` (frame p50 at Balmora rooftops and Vivec, both renderers);
   s850 (`route` segment: the chunk build hitch, frames over 100 ms must not rise); s742
   `MEASURE_TIER=high` (memory: chunk VBOs smaller, the simplified-template cache bigger);
   s1280 `DRAWUP_PLACES=isles-fields,ghostgate` walk (no `far-jump` from LOD pops).
- **Pass:** s990 vista indistinguishable past 0.5 of the view distance (maintainer's look call),
  GPU busy or frame p50 down on high, s850 p95 not worse.
- **Cost:** high tier gains most (min size 0.005 pages the most objects): GPU vertex work at range
  down ~40-60%; CPU +simplification at first use of each mesh (~1-5 ms for a 2k-triangle mesh in
  wasm: measure with s850), then cached; memory +the simplified templates (a few MB), minus smaller
  chunk VBOs; download none. Low/mid: same, smaller. Engine rebake; no WG5 change.

### 3. Groundcover from a licensed mod (P3)

No engine work: the served-mod stack already emits `groundcover=` lines
(`play/index.html` ~3774-3876, `mwdata-mods.json` `groundcover`, Backlog 301). Steps: written
permission from the mod author (`upstream-openmw-community.md`), the maintainer's look call, the
mod served per `meshes-mop-served-mod.md`, then the page writes `[Groundcover] enabled = true`,
`density` 0.3/0.6/1.0 and `rendering distance` 2048/4096/6144 by tier (new `TIER` fields). Test:
`webgfxsettings.test.ts`, s990 views `isles-paddy`/`isles-trees` (look; frame cost per tier), s742 (memory), s992
(WebGPU groundcover instancing). **Cost:** GPU-heavy on iGPUs (+2-6 ms at full density), download
+the mod's meshes and textures (tens of MB). Page + served data; no rebake.
