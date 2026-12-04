# The texture atlas builds nothing on retail data: the mip-chain gate, and what it can reach once fixed

Area: draw calls (OT3-1069, the load-time atlas of OT3-211). Priority: **P1** (the atlas is on by default in
every release since `424ce71c` and live in release 3c, and it does nothing; s1283's A/B measured noise). Read
2026-12-01 (thirteenth standing agent, pass 16) from release 2c's graphics run
(`~/opentes3-work/logs/gfx-d302fd67.out`, s1283 lines 1220-1427), the baked sources at `d302fd67`
(`openmw/components/sceneutil/textureatlas.cpp`, `openmw/components/resource/scenemanager.cpp` 1040-1056, 504-530)
and a scan of every retail DDS and NIF in Morrowind.bsa, Tribunal.bsa and Bloodmoon.bsa (scratch tools, nothing in
the repo). Related: OT3-1069, OT3-1070 (mipmaps), OT3-1074 (telemetry), OT3-1125 (instancing), OT3-1073 (terrain
texture array), `frames-release-2c-read.md`.

## Status: release 5 (live 2026-12-01 14:13 UTC, engine `5a5baf2fad2c`)

`0c9b9989c` (OT3-1069, in release 5's head `1094ea849`) did A1, A2 and most of A3 below:

- **A1.** The gate now asks for the stored levels down to 8 texels, or `sAtlasMaxExactLevels` (3, what a 16-texel
  gutter copies), whichever is fewer. `buildDxtAtlas` copies `min(gutter levels, the shortest input chain)` levels
  block for block and rebuilds every level below to 1 x 1. No-mip textures are still refused.
- **A2.** `AtlasStats` counts the first reason each shape group was left alone (`units`, `controllers`, `texMat`,
  `rigMorph`, `uvRange`, `notDxt`, `mipsShort`, `single`, `stateDiffers`) and publishes on the first load, on every
  load that packed something and at most once a second otherwise. The telemetry line adds `atlasWhy=` (the three
  largest) while `atlasMeshes=0`.
- **A3.** s1283 boots B A A B (`MEASURE_ATLAS_ROUNDS` 2), samples 20 s a view, fails at once when the first atlas
  boot packed nothing (with the engine's reasons), and calls a change inside the same-side spread "no change" (a
  Student-t 95% interval per renderer and tier). The clock and the weather are still not pinned.
- Tests: 16 `testtextureatlas.cpp` cases on retail-shaped chains (the old gate fails 4), `atlasab.test.ts`,
  `glperf.test.ts`.

**Not yet run:** no s1283 on the fixed code (release 5's proof ran s1068 and the journey list, not s1283), so the
draw saving, the look and `atlasPeakMb` per tier are unmeasured. The ship rule in step 5 below was therefore not
met: the fix went live on the unit tests. The live readings are at the end of this note: **release 6's first player
(15:48 UTC) shows it building** (Seyda Neen 22 meshes, 46 merged, 2.1 MB peak, 30 ms); the draw saving is still unmeasured.

## What the run says

s1283 booted each town twice on high, WebGL2 (`?atlas=0`, then `?atlas=1`). All three `atlas1` boots report
`{"on":1,"meshes":0,"atlases":0,"tiles":0,"shapes":0,...,"refusedFit":0,"refusedWaste":0,"refusedBudget":0,"kept":0}`:
Seyda Neen, Balmora and Vivec alike. The scenario's verdict lists "the atlas packed no mesh" three times.

So every difference in that A/B is noise, and it is large:

- Seyda Neen `grazing`: frame p50 65.07 -> 24.52 ms (-62%), GPU 37.97 -> 12.32 ms; `shore` -28%. Nothing was built.
- Vivec: SSIM 0.795-0.90, 28-68% of pixels differ. The picture changed between two boots with the same textures
  (time of day, weather, NPC positions, water).
- Draw counts move by up to 8% between two boots of one view (Balmora `river` 2283 -> 2120) with no atlas.

Two boots of one view can't tell a 5% draw saving from noise. OT3-1069's own A/B needs a fixed clock and weather and
several boots per side (step A3).

## Why nothing is built

`isAtlasable()` (`textureatlas.cpp` 457-466, unchanged on OpenTES3's head) requires a DXT image whose stored mip
chain goes down to the level where the shorter side is **one block (4 px)**:

```cpp
return static_cast<int>(image.getNumMipmapLevels()) >= log2i(std::min(s, t) / 4) + 1;
```

The retail textures stop one level earlier. In all 6,245 DDS files of the three BSAs:

| mip chain | DXT1 | DXT3 |
|---|---|---|
| stops where the shorter side is 8 px (two blocks) | 3,707 | 1,377 |
| full, to 1 x 1 | 396 | 354 |
| to 4 px | 40 | 7 |
| none | 38 | 233 |

(plus 93 uncompressed). A 256 x 256 has 6 levels (256 ... 8), and the gate wants 7. A 256 x 128 has 5 levels and
the gate wants 6. **81% of the textures (5,084) fail the gate on their mips alone.** Only about 750 can pass (the
full chains, mostly Tribunal and Bloodmoon). The unit tests build their images with full chains (`makeDxtWith(...,
levels 0)`), so they never met a retail chain.

The other gates take most of what is left:

- **UVs in [0, 1].** Only 9,124 of 32,560 textured shapes (28%) keep their unit-0 UVs inside [0, 1]. Tiling
  architecture (walls, floors, roofs) repeats its texture and is out by design. With a 0.01 tolerance (exporter
  rounding, such as 1.0001), the unit-UV shapes on candidate meshes rise from 1,505 to 2,518.
- **Siblings.** A shape needs at least one sibling under the same parent with the same state and another texture.

Upper bounds from the scan: a mesh counts when at least two of its shapes have unit UVs and at least two of its
textures pass the format and mip gate. This does not check the sibling and state rule. Placements are the STAT,
ACTI, CONT, DOOR, LIGH and FURN references in the three ESMs.

| gate | meshes | placements (of 300,279) |
|---|---|---|
| today (mips to 4 px), exact [0, 1] | 253 | 6,197 (2.1%) |
| today, UVs within 0.01 | 299 | 8,029 (2.7%) |
| mips to 8 px accepted, exact [0, 1] | 1,367 | 50,634 (16.9%) |
| mips to 8 px, UVs within 0.01 | 1,619 | 58,167 (19.4%) |

Per town, for the s1283 cells (exterior placements):

| town | today | mips to 8 px | top candidates once fixed |
|---|---|---|---|
| Seyda Neen (3 cells, 667 refs) | 0 | 126 (19%) | `ex_nord_win_01/02`, `ex_nord_door_01`, `flora_bc_tree_02`, `ex_common_plat_end` |
| Balmora (6 cells, 1,115) | 2 | 386 (35%) | `hlaalu_loaddoor_ 02`, `ex_hlaalu_buttress_03`, `ex_hlaalu_dsteps_03`, the street lights |
| Vivec (24 cells, 3,549) | 95 (doors) | 1,165 (33%) | `light_de_streetlight_01`, `furn_de_lightpost_01`, `ex_barnacles_02/03`, `in_cave_plant00` |

Vivec's 95 "today" placements are load doors whose shapes differ in state, so 0 is consistent with the run.

**Why the stats showed nothing.** `publishAtlasStats()` runs only when `atlasTextures()` changed a shape
(`scenemanager.cpp` 1051-1055). A world where nothing qualifies therefore publishes only `on`, and every counter
stays 0, the refusals included. The telemetry (`omwAtlasTelemetry`, page line 550) can't tell "nothing qualified"
from "everything was refused".

**Live today:** `[Models] texture atlas = true` is the default (settings-default.cfg 1131), and release 3c carries
it. Every player runs the collect pass on every mesh load (a visitor per template: cheap) and gets no atlas. When
the gate is fixed, the atlas starts acting for every player at once. That fix is a look change and a memory change
(up to the 192 MB budget) that no player has run yet, so it ships only after s1283 passes on its own merits.

## What the atlas is worth to the overhaul

It is a CPU item (draws), and the realism track spends CPU: OT3-1133's AO pass, the foliage and sway notes' extra
vertex work, and WebGPU at 1.10x WebGL2's frame (`renderer-parity-measured-overhaul.md`). Once fixed, the atlas
reaches about a third of the placed objects in Balmora and Vivec: the small, many-shaped meshes (lamps, doors,
windows, barnacles, cave plants). Those meshes are exactly the ones OT3-1125's instancing does not cover. Tiling
architecture stays out unless A4 is done.

## How-to

Files: `openmw/components/sceneutil/textureatlas.cpp` (`isAtlasable`, `buildDxtAtlas`'s level count, the rebuilt
levels), `textureatlas.hpp` (`AtlasStats`), `openmw/components/resource/scenemanager.cpp` (1040-1056,
`publishAtlasStats`), `openmw/apps/components_tests/sceneutil/testtextureatlas.cpp`, `play/index.html`
(`omwAtlasTelemetry`), `wasm-build/atlas-ab.mjs`, `wasm-build/mp-scenarios/s1283-atlas-ab.mjs`,
`server/test/atlasab.test.ts`.

1. **A1, accept the retail chain.** In `isAtlasable`, require the stored chain down to the level where the shorter
   side is **8 px or less**, i.e. `>= log2i(std::min(s, t) / 4)` levels, at least 1. Even simpler: accept any chain
   whose last level is still whole blocks, and let the existing rebuild (decode, box filter, re-encode) make every
   level below the last exact one. `buildDxtAtlas` already rebuilds the levels below the exact ones (OT3-1069 (2)).
   Check that its exact-level count is the minimum over the inputs, not the gate's figure. A tile of 8 px at its
   last exact level still copies whole blocks, and the gutters at that level are 4 texels (one block), which the
   gutter rule already allows.
   - Test: a new `testtextureatlas.cpp` case with retail-shaped inputs (256 x 256 with 6 levels, 256 x 128 with
     5, DXT1 and DXT3). The case asserts that they are atlased, that each exact level matches the source, and that
     each rebuilt level shows the tile's own colour. It must fail on today's gate.
   - Also a case that a chain stopping at 16 px is still refused, or rebuilt, as decided.
2. **A2, stats that say why.** Count each rejection in `CollectVisitor` and the bucket loop:
   - `mipsShort`, `notDxt`, `uvRange`, `units` (more than one texture unit), `texMat`, `controllers`, `rigMorph`;
   - `single` (a bucket with one image), `stateDiffers`.

   Publish them with the stats on the first mesh load and then at most once a second, not only when a shape changed.
   Add `atlasWhy=` to the telemetry line when `atlasMeshes=0` (the three largest counters). Test: `atlasab.test.ts`
   and `glperf.test.ts` read the new fields.
3. **A3, an A/B that can see 5%.**
   - s1283 first asserts `meshes > 0` on the `atlas1` boot, before measuring anything. Today it measures first and
     fails last, which cost a 23-minute run.
   - Pin the clock and the weather for both boots (the scenario's `start=` plus a fixed hour, Clear weather).
   - Boot each side twice, alternating (A B A B), and compare the medians.
   - Report the per-view spread of the two same-side boots next to the A/B delta. A delta smaller than the spread is
     "no change", not a win or a loss.
   - Release 2c's run is the noise reference: up to 62% frame and 8% draws between "identical" boots.
4. **A4 (later, after A1-A3 show a win), tiling shapes through a texture array.**
   - Shapes whose UVs leave [0, 1] can't share an atlas, because the gutters cover only 4-16 texels of repeat.
     They can share a `sampler2DArray` layer set of one size and format, which WebGL2 has. Bucket siblings by (size,
     format) and give each shape a layer index (a vertex attribute or a per-draw uniform after the merge). The
     objects shader then samples `texture(diffuseArray, vec3(uv, layer))`, and repeat works natively.
   - This is the same machinery OT3-1073 needs for terrain, so share the layer-set builder.
   - It needs a shader define (`@diffuseArray`) and a WG5 corpus variant for WebGPU (`renderer-parity-measured-
     overhaul.md` WP2).
5. **Ship rule.** A1 changes what every player sees and holds in memory. Ship it only together with A2 and with
   s1283 passing under A3 on low, mid and high. Check `atlasPeakMb` against each tier's budget, and lower the budget
   on low (96 MB) if the low tier's wasm heap is tight.
6. **Test frames:**
   - s1283's 12 views per tier; SSIM 0.97 or more against `?atlas=0` on views with the clock pinned.
   - s992's 8 still views on both renderers, for WebGPU parity.
   - A close look at street lamps and Nord windows at 2 m and 30 m, for mip seams at the tile gutters (the rebuilt
     levels are the risk).

**Cost per tier** (estimates from the scan; A3 measures them):

| tier | load time | memory | draws | frame |
|---|---|---|---|---|
| low | the atlas build, about 5-20 ms per qualifying mesh template, once per template, on the loading thread | atlases up to the budget (192 MB today; 96 MB proposed on low) | a guess of 5-12% fewer in towns: the qualifying meshes are about a third of the placements, but merging saves only the extra shapes | follows the draws on CPU-bound machines |
| mid | same | same as low | same | same |
| high | same | same as low | same | same |

- The GPU is unchanged.
- WebGPU gains the same draw saving.
- Download: none (built at load). Licences: none (our own code, retail data in memory only).
- **Needs:** an engine rebake (C++ and page), and s1283 on all three tiers.

## Live, release 5 (read 2026-12-01 14:15-14:58 UTC)

**No reading yet.** The release went live at 14:13 UTC (`opentes3-mp` restarted then). From 14:15 to 14:58 the
gateway's log (`docker logs --since 3h opentes3-mp`, read-only) held no `[telemetry]` line and two `conn.open`
events (the deploy's own probes): no player had joined in the first 45 minutes. So whether the atlas now builds for
players is still open. What the fields will say, and what each answer means:

- **`atlas=1 atlasMeshes=N` with N > 0:** the fix works live. Then read, per tier and per scene: `atlasMerged` (the
  state sets made equal, the draw saving's upper bound), `atlasMb` and `atlasPeakMb` against the 192 MB budget (a
  low-tier peak near the budget is the case for the 96 MB low budget in step 5), `atlasMs` (load cost),
  `atlasRefused=fit/waste/budget` (any budget refusal means the budget binds), and whether `draws=` in towns drops
  against pre-release lines from the same cells (for scale: release 2c's s1283 Balmora `river` view drew 2,120-2,283
  on high).
- **`atlas=1 atlasMeshes=0 atlasWhy=...`:** still nothing; the three largest reasons are named. `mipsShort` on top
  would mean the A1 gate still misses a retail chain shape the unit tests don't have; `uvRange` or `single` on top is
  the data's own limit (the scan's upper bound is 17-19% of placements, so `uvRange` leading is expected, but not
  with 0 meshes).
- **`atlas=0`:** the client opted out (`?atlas=0`); the page sets no tier override, so every tier runs it by default.

The read is aggregated: count the lines per `tier=` and per answer, never copy a line (they carry session details).

## Live, release 6 (read 2026-12-01 15:33 UTC)

**Still no reading.** Release 6 went live at 15:22 UTC (engine `5db57bd2a01b`; `opentes3-mp` restarted then, so the
gateway's log starts there). From 15:23 to 15:33 it held no `[telemetry]` line and three `conn.open` events (the
deploy's probes): no player yet. Release 5's log held none up to 15:02 either (passes 25 and 26). The live answer waits on players;
s1283 on release 6's images (the coordinator's `~/opentes3-work/logs/s1283-r6*`) is the nearer source.

## Live, release 6: the first reading (read 2026-12-01 15:51 UTC)

**The atlas builds for a player.** The gateway's log (read once, `docker logs --since 24h opentes3-mp`, read-only;
counted, no line copied) held 33 `[telemetry]` lines from 15:48:33 to 15:51:48 UTC: one session, a new character
(`chargen=1` throughout), `tier=high` on every line, `atlas=1` on every line, and **no `atlasWhy=`** (it appears only
with `atlasMeshes=0`). Two scenes, so two atlas states:

| scene | lines | `atlasMeshes` | `atlasMerged` | `atlasMb` / `atlasPeakMb` | `atlasMs` | draws p50 (p90) | `progs` p50 | GPU ms p50 (p90) |
|---|---|---|---|---|---|---|---|---|
| Imperial prison ship (interior) | 19 | 2 | 3 | 0.3 / 0.3 | 4 | 233 (527) | 24 | 3.23 (3.95) |
| Seyda Neen, cell -2,-9 (exterior, 13 actors) | 14 | 22 | 46 | 1.6 / 2.1 | 30 | 714 (1,303) | 144 | 7.29 (12.06) |

What it settles and what it leaves open:

- **A1 works on retail data, live.** Release 2c's s1283 had `meshes 0` in Seyda Neen; release 6 packs 22 mesh
  templates there, folding 46 state sets. The scan's upper bound for Seyda Neen was 126 of 667 placements (19%, the
  table above); 46 merged shapes is the right order for the windows, doors and platform ends it names.
- **Memory and load are small.** A 2.1 MB peak against the 192 MB budget, so the budget does not bind at a town's
  scale and step 5's 96 MB low budget is not needed for Seyda Neen (Balmora and Vivec are still unread). 30 ms of
  build for the town, on the loading thread.
- **The draw saving is still unmeasured.** There is no `atlas=0` line from the same cells to compare with, and one
  session cannot tell 46 folded state sets from boot-to-boot spread (release 2c: 8% on draws). That stays s1283's
  job (A3; `~/opentes3-work/logs/s1283-r7*` once the coordinator runs it). Upper bound from this reading: 46 fewer
  state changes in a 714-draw view, about 6% if each fold saves a draw, inside the 5-12% guess in the cost table.
- **Not the atlas:** the session's worst frame (41 s, `sfsStallMs` 38 s on one Seyda Neen line) is the first
  exterior's data stream, not the atlas (`atlasMs` 30). The renderer is not on the line, so WebGL2 against WebGPU is
  unknown for this session.
- Still open: low and mid tiers (no line yet), Balmora and Vivec, and the look (mip seams at the gutters, step 6).

## Live, release 6: the same session, 15 minutes on (read 2026-12-01 16:02 UTC, pass 30)

The gateway's log, read once more (counted, no line copied), holds 159 `[telemetry]` lines, still the one high-tier
session in character creation. **The atlas grows as the town streams in**, and refuses only on waste:

| time (UTC) | scene | `atlasMeshes` | `atlasMerged` | `atlasMb` / `atlasPeakMb` | `atlasMs` | `atlasRefused` fit/waste/budget |
|---|---|---|---|---|---|---|
| 15:50:46 | Seyda Neen (-2,-9), first look | 22 | 46 | 1.6 / 2.1 | 30 | none |
| 15:52:16-15:52:39 | same cell, neighbours loading | 31, 33, 41, 45 | 67, 77, 89, 96 | 1.9 / 2.1-2.3 | 42-57 | 0/1-3/0 |
| 15:54:16 | same cell, settled | 49 | 100 | 1.9 / 2.3 | 61 | 0/3/0 |
| 15:59:40 | Census and Excise Office | 61 | 124 | 2.0-2.3 / 2.3 | 77 | 0/5/0 |

- **A1 keeps working as cells stream:** 22 meshes became 49 in the same cell over 3.5 minutes, each step on a cell
  load. The cumulative build time is 77 ms for 124 merged state sets; the peak stays at **2.3 MB**, 1.2% of the
  192 MB budget, so `refusedBudget` is 0 everywhere and the low tier's 96 MB would not bind either.
- **The long frames are not the atlas.** Every frame over 1 s on these lines (13 of them, 1.6-41 s) carries an
  `sfsStallMs` of the same size or is a cell change: the data stream, as at 15:50. The atlas's own step is 4-16 ms
  per growth.
- **`refusedWaste` 3 to 5**: a handful of meshes whose UVs would waste most of a tile; none refused for fit.
- **The draw saving is still not measurable from the field, and the field says it matters less than hoped:** the
  same cell went from 714 to about 3,350 draws as the neighbours loaded (p50 of 61 settled lines), with 100 merged
  state sets. 100 folds in 3,350 draws is at most **3%**, below the 5-12% guess in the cost table. On this session
  each draw costs about 8 µs of engine CPU (`budget-realism-per-tier-combined.md`, "Field, release 6"), so the atlas
  saves at most 0.8 ms of a 35 ms frame here. The atlas stays worth having (free, 2.3 MB), but the Seyda Neen draw
  count needs the other draw levers (terrain in one pass, OT3-1073; one draw per NPC body, OT3-1108 and OT3-1114;
  the archived `perf-cpu-draw-calls.md`), not texture sharing alone.
- **s1283 did not run in release 7's proof run**: it is a measurement scenario and skips without `MEASURE_ON=1`
  (`proof-r7.out`: "SKIP ... set MEASURE_ON=1"). The A/B needs the coordinator to run it with that flag.
- Still open: low and mid tiers, Balmora and Vivec, the A/B (s1283 with `MEASURE_ON=1`), and the look (step 6).

## Implementation spec (pass 56, INDEX rank 8): the measurement on retail data

The fix (`0c9b9989c`, A1-A3) is live since release 5 and in `morrowind:hbada13b8`; release 6's first player showed
it building (Seyda Neen 22 meshes). The draw saving, the look and `atlasPeakMb` were never measured: **s1283 has
not run since the fix.** No code needed.

- **Run (coordinator):** s1283 `MEASURE_ON=1` on `morrowind:hbada13b8` / `openmw-mp:hbada13b8` from the pinned
  `sweep-bada13b8` worktree, 1 lane, no retry, quiet machine (SESSION-LOG pass 56 batch, item 7). Defaults:
  `MEASURE_ATLAS_ROUNDS=2` (B A A B), `MEASURE_SAMPLE_S=20`, scenes Seyda Neen, Balmora, Vivec, WebGL2 high.
  Second run, only if the first PASSes: `MEASURE_RENDERERS=webgpu` on an `OMW_WEBGPU=1` engine and
  `MEASURE_TIERS=mid`.
- **Expected:** the atlas gate passes at once (`atlasMeshes > 0` on the first `atlas1` boot; on the 12-01 run it
  failed here); per renderer/tier a draw change with its Student-t 95% interval, called "no change" when inside
  the same-side spread; target from the scan above: Balmora and Vivec draws -5% or better at the street views,
  Seyda Neen smaller; `atlasPeakMb` under the 192 MB budget (expect well under 32); the look pair within
  SSIM 0.85 or no further apart than two same-side boots.
- **Read:** into this note (one row per view) and a comment on OT3-1069. If the interval cannot see 5%, record it
  and do not rerun with more rounds unless the maintainer asks (the atlas is cost-neutral when it does nothing).
- **Rollback:** `?atlas=0` / `[Models] texture atlas = false`.
