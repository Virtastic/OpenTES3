# Upstream OpenMW rendering changes since our fork (2026-07 to 2026-12): what to port

Pass 60 (2026-12-04). Source: GitLab API, merged MRs into `master` since 2026-06-25 (359 MRs; filtered by title,
then read), and upstream `CHANGELOG.md` (now headed 0.53.0) diffed against ours. Our `openmw/` came in on
2026-07-02 (`2600f5ba5`) from upstream master at 0.52-dev; no OT3 commit names any MR below.

**Correction to `archive/upstream-openmw-community.md`:** it lists #6359, #7176, #8853, #9252, #9301, #9357,
#9398, #9422 as "0.52, we already have". They are in upstream's **0.53.0** section and **not** in our tree
(our CHANGELOG stops at #9157; code checked for !5470, !5501, !5678, !5689). Clustered lighting (#6900) we do have.
Pass 61 corrected the archive note with a per-issue table: #9252, #9357, #9398, #9422 go in OT3-1530's bundle
(!5470, !5636, !5689, !5608); #6359 and #8853 ride OT3-1529 (!5501, !5678); #7176 skipped (pass normals off);
#9301 stays P3 (!5442).

Every link is `https://gitlab.com/OpenMW/openmw/-/merge_requests/<n>`. Effort: S < half a day, M 1-2 days, L more.
All are engine rebakes (C++ and/or shaders in `openmw.data`); none touches multiplayer state.

## Ranked

| # | MR | what | web | effort | risk | P |
|---|---|---|---|---|---|---|
| 1 | !5501 (+!5678, !5691) | remove the refraction RTT: refraction from an opaque colour/depth copy | yes, CPU win | L | look at waterline | **P1**, own note `upstream-refraction-rtt-removal.md` |
| 2 | !5509 | sampler uniforms set once per program, not one `osg::Uniform` per stateset (62% of all uniform entries in their fixture) | yes; WebGL2 mainly | M | low | **P1**, feeds OT3-1510 |
| 3 | !5536 | drop empty post-processing uniform stacks from `State::UniformMap` | yes, both | S | low | **P2** |
| 4 | !5532, !5554 | terrain preloading with lead time near cell borders; preload around a static camera | yes | S / M | low | **P2** |
| 5 | !5499 | cache sound file heads so sound starts do not wait for storage | yes, loading | M | medium (VFS) | **P3** (audio, not graphics; for whoever owns OT3-1502) |
| 6 | !5470 | wider LOD range test for active-grid object paging (#9252) | yes, look | S | low | **P2** |
| 7 | !5401 | NiLODNode ranges no longer overlap (#8134: double-drawn LOD meshes) | yes, look + draws | S | low | **P2** |
| 8 | !5690, !5596, !5695, !5652 | animated alpha in transparent depth; alpha controllers win over spell alpha; every NiUVController texture unit animated; particle affectors on saved particles at load | yes, look | S each | low | **P2** bundle "NIF correctness" |
| 9 | !5636, !5608, !5689 | night sky rotation from game time (deterministic, right direction); vanilla moon phases/visibility; moon texture LOD bias (sharper moons) | yes, look | S each | low; sky rotation is per client, now consistent between friends | **P2** bundle "sky vanilla" |
| 10 | !5512 | terrain normals blended additively for post-processing (#9428) | only if pass normals are on (off on the web) | S | none | P3 |
| 11 | !5739 | AMD: fog shader division by zero when fog start == end | yes: WebGL2 on AMD/ANGLE-D3D could hit it | S | none | **P2** (cheap insurance, check our fog.glsl) |
| 12 | !5442 (+!5549) | in-game shadow settings | partly: our shadow tier is URL/tier driven | M | medium | P3 |
| 13 | !5548 | spell projectiles make water ripples (#9302) | yes, look | S | none | P3 |
| - | !5515 | share light-list statesets between nodes lit by the same lights (8% faster in a busy market) | **already ours**: `getLightListStateSet` cache, OT3-1049 view key (`lightmanager.cpp:617`). Compare their key (`RefMatrix*` + light ids, one slot) with SG1 (OT3-1513) when that lands | - | - | - |
| - | !5678 | strict depth test for water (#8853, sun glare cut at horizon) | the bug needs `GL_DEPTH_CLAMP`; WebGL2 has no `GL_ARB_depth_clamp`, so `DepthClampCallback` (`water.cpp:488`) is off. Take it with !5501 only | S | - | - |

Not worth it: the OSG-ownership refactors (!5609, !5610, !5622, !5625, !5626, !5672, !5676), the "renderer-agnostic"
interfaces (!5700, !5707, !5709: groundwork for upstream's future GPU renderer, worth watching but they would
conflict with our WebGPU backend), fixed-function state removal (!5461, !5465, !5467/!5479, !5449, !5481: we already
run shaders only; !5481 moves material state, which our WebGPU slot path reads: check before any later port that drags it in), ESM4/OpenCS items.

## Notes per item

- **!5509 sampler binding.** We intern sampler uniforms (`shadervisitor.cpp:860`, `ShaderManager::getSamplerUniform`),
  so the pointer is shared, but each stateset still lists them and OSG's `applyUniformList` walks them for every
  leaf. Upstream removes them from statesets and sets them once per linked program (`SamplerProgram`). That shrinks
  exactly the walk UA1 (OT3-1510) targets: do it first or with UA1; parity is the WebGPU slot path, which binds
  textures by slot and does not read those uniforms (check `wg_leaf.hpp`). Saving: a share of UA1's 2.5-3 ms on
  WebGL2, small on WebGPU.
- **!5536 empty uniform stacks.** Post-processing's canvas pushes and pops temporary statesets; OSG leaves empty
  entries in the map that every later `State::apply` walks. We run the post canvas every frame (AA pass, rank 3), so
  this is a small, safe win on both renderers (OSG-side behaviour, code in `components/fx` / `postprocessor`).
- **!5532/!5554 terrain preload.** Near a cell border, prediction used the live grid's hysteresis and started late;
  the fix removes hysteresis from prediction and aborts a stale preload. On the web, chunk loads come over
  `/mwdata` streaming, so lead time matters more than on desktop: fewer hitches at crossings
  (`perf-local-map-rtt-cell-crossing.md` is the same moment). Measure with the cell-crossing frame time.
- **!5470, !5401 LOD.** Active-grid paging picked the wrong LOD (visible pops near the player); overlapping
  NiLODNode ranges draw two LODs at once (extra draws, z-fighting). Both one-file fixes.
- **Sky bundle.** Sky rotation used real time since start, so two friends see different star fields and a reload
  jumps it; upstream uses game time. With per-character rest clocks (phases) each client's game time is its own,
  which is the intended look. Moon LOD bias matches the vanilla sharp moon without shimmer.
- **!5739 fog.** `fogEnd == fogStart` divides by zero; WebGL2 on Windows goes through ANGLE/D3D11, where NaN
  handling differs. Our interior fog (rank 6, OT3-1194) changes fog distances, so take it before that.

## Suggested order (OT3-1530; !5501 is OT3-1529)

One "upstream S bundle" engine bake: !5536, !5470, !5401, !5739, the NIF bundle, the sky bundle (all small, each with
an upstream test or screenshot); then !5509 with UA1; then !5501 behind `?norefr`, with a LOOK CALL screenshot set.
Each cherry-pick should keep upstream's author and MR number in the commit message (GPL-3.0, same licence as ours).
