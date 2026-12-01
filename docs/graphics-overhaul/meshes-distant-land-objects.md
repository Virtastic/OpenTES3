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
