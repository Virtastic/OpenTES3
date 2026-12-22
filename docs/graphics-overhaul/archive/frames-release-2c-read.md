# Release 2c's graphics frames read against the notes, the low tier's lost skyline, and long-view poses

Area: evidence for the tickets and notes below, plus one new item (LV1). Priority: **P2** (LV1), the rest is evidence.
Read 2026-12-01 (eleventh standing agent, pass 14) from the coordinator's graphics run on release 2c (`d302fd67`,
engine `34436641`): `~/opentes3-work/logs/gfx-d302fd67.out` and its two lane logs, and the frames in
`.claude/worktrees/sweep-d302fd67/wasm-build/harness-out/{edge-aa,drawup,lampwalk}` (WebGL2 on the Arc A750 through
ANGLE, 1280 x 633). The poses were checked against the land heights of the three ESMs (1,436 `LAND` records,
ray-marched in a scratch tool). Related: OT3-1068, OT3-1071, OT3-1048, OT3-1146, OT3-1156, OT3-1069 (the atlas built nothing), OT3-1106,
`interior-fog-distance-colour.md`, `fog-exterior-aerial-weather.md`, `fog-night-moonlit-haze-mournhold.md`,
`foliage-backlit-leaves-canopy-normals.md`, `materials-glass-metal-classes.md`.

## What ran

- **s1068 edge AA** (high: 6 poses, mid and low: 2 each): every tier logs "chain load says edge antialiasing on", but
  **the pass never ran** (correction, pass 18). That line is `postprocessor.cpp`'s setting echo (`[pp] edge
  antialiasing on`), printed whether or not the technique loaded. The technique itself failed to parse on every client:
  `Fx::Lexer::scanToken` skipped comments only inside a shader body, and `edgeaa.omwfx` (both the repo copy and its
  fsroot mirror) opens with the licence header, so the engine logged "Failed parsing technique 'edgeaa' ... unexpected
  token </>" and dropped it from the chain. The scenario's `pp:off:edgeaa` error ("Failed loading shader 'edgeaa'") is
  the same fault met by the toggle, not a separate test bug. The fix (`e0a2ba654`, OT3-1063 finding 026: comments
  skipped outside shader bodies, `server/test/fxlexer.test.ts`) is queued for release 5. RESULT 0/9 for that reason.
  So every `edge-aa/*-on.png` is a frame **without** AA, and so is every other frame of releases 2c to 3c, live
  included: OT3-1068 has never run for any player.
- **s1280 draw-up** (high, 21 segments: noon, dusk, 23:00): 5/21 clean. The walk legs report "the frames did not
  move" (walked 157-603 units by the log, so a detector or pose issue, being looked at as a scenario bug).
- **s1284 lamp walk** (high, 23:00, 6 places, still/turn/walk/back with `__omwLightStats` and `__omwShadowStats`).
- **s1283 atlas A/B** (high, WebGL2 only: no WebGPU harness image) started at about 07:25 UTC. Its first pair,
  Seyda Neen (read at 07:35): `atlas1` logs `{"on":1,"meshes":0,"atlases":0,"tiles":0,"shapes":0,...,"buildMs":0}`,
  **the atlas was switched on and built nothing**. So the pair's differences are noise: draws 1,862 / 1,126 / 2,167 /
  1,546 with the atlas off against 1,772 / 1,040 / 2,268 / 1,563 "on" (street, coast, shore, grazing), and GPU time
  42 / 20 / 37 / 38 ms against 38 / 17 / 20 / 12 ms: up to 3x between two runs of the same work, with the other lane
  (s1284) sharing the GPU. The scenario's own verdict wants "atlas=1 on with meshes packed", so it will fail on this. For OT3-1069: find why no mesh qualified (the gate that refuses, or the switch not reaching
  the loader) before reading any atlas numbers, and measure on one lane.
  **Verdict (pass 16):** s1283 FAILED. Balmora and Vivec also built nothing (`meshes 0` on all three `atlas1` boots),
  and Vivec's look diff (SSIM 0.795-0.90 with nothing built) shows how much two boots differ on their own. The cause
  is `isAtlasable`'s mip gate: it wants each texture's chain to reach 4 px, and 81% of the retail DDS files stop
  at 8 px. The whole read and the fix are in `atlas-retail-mip-chains.md`.

## What the frames say, note by note

| subject | frames / stats | reading | for |
|---|---|---|---|
| Edge AA | `edge-aa/*-on.png`, all tiers | **No AA in these frames** (correction, pass 18: the technique failed to parse, see above). The coordinator's "clean edges" was read on single-sample frames, so they are the no-AA baseline for release 5. Hard steps per 1,000 px (`edge-aa.mjs` `hardSteps`, step 40, share 0.75; whole frame / upper 45%): high seyda-shore 10.2 / 14.6, seyda-coast 25.4 / 38.6, balmora-rooftops 28.1 / 32.6, balmora-east-bank 25.4 / 23.3, balmora-street 10.4 / 12.0; mid seyda-street 13.2 / 21.3, balmora-rooftops 25.6 / 27.6; low seyda-street 16.1 / 27.7, balmora-rooftops 21.7 / 18.7 (1280 x 633). The black specks in the tree canopies are whole leaf cards lit from behind, not aliasing (the foliage note). Release 5's run (`aa-release-5-measured.md`): the off frames match this baseline and the on frames fall 31-50% below it. | OT3-1068; `foliage-backlit-leaves-canopy-normals.md` |
| Light cut | `lights` on all 37 readings of s1284 | **overflow 0 everywhere**: at most 20 candidate lights on one node (Balmora street walk) against `max lights = 32` (every tier, `play/index.html`). The OT3-1071 cut never acts in these six places, so any "dark to light" seen there is not a light-list cut. `repicks` 613 and 450 only on the Balmora street and Seyda docks walks: second-view picks (OT3-1049's key), along water. | OT3-1071, OT3-1049, OT3-1106 |
| Shadow reach | `shadows cascades 2 split 1024` on every exterior reading | Release 2c's tiers: high 4096 units (**58 m**, two cascades split at 1,024, fade from 0.45), mid 3072 (44 m, two), low 512 (7 m, one). In interiors the split follows the scene's depth (Mages Guild 361; the Waistworks walk back 1007 down to 122). | OT3-1048 (landed) |
| Night shadows | `drawup/webgl2-ghostgate-night.png` | The night light's shadows are black: luma 3-4 inside the band on the rock, 16-31 on the lit rock beside it (5-10x). The 23:00 Balmora street frame shows the same hard NPC shadow. | OT3-1146, `fog-night-moonlit-haze-mournhold.md` |
| Interior fog | `drawup/webgl2-vivec-waistworks-night.png` | The far end of the corridor (2,000+ units, the vanishing point) is `43, 31, 17`, the mid wall `42, 30, 16`: no fog at the far wall, as `interior-fog-distance-colour.md` predicts (0.41 with its F1). | that note's F1 |
| Water | `drawup/webgl2-seyda-docks-dusk.png` | The prison ship's hull and the pier posts have no reflection: `reflection detail = 0` (sky only) on every tier (`play/index.html`, "[Water]"). | OT3-1156 |
| Dwemer metal | `drawup/webgl2-arkngthand-night.png` | The Hall of Centrifuge's metal reads as dull dark stone (lum 21.6), torch flames bright but small pools. | `materials-glass-metal-classes.md` M1 |
| Exterior haze | `drawup/*-noon,dusk` | Not judgeable: the ray-march shows every exterior pose's sight line ends on near land (isles-fields at 1.9-3.5 km, ghostgate 3.3-4.8 km, pitch +3 to -10 degrees). Long-view poses below. | `fog-exterior-aerial-weather.md`, NH1 |
| Bottles | `drawup/webgl2-balmora-mages-night.png` | No shelf in view (a tapestry wall and an NPC), so no glint frame for G1 yet. | `materials-glass-metal-classes.md` G1 |
| Low tier skyline | `edge-aa/webgl2-{high,mid,low}-balmora-rooftops-on.png` | The same pose: the upper band (y 30-200) is **41% sky on high, 62% on mid, 82% on low**. On low the hills north of Balmora are gone and the far town is grey: Clear's fog runs 6,144-8,192 there. | LV1 below |

## LV1: give the low tier its skyline back (terrain to 12,288, objects culled harder)

The low tier draws everything to 8,192 units (one cell), so the hills that frame Balmora, the Foyada and Vivec's
cantons from across the bay are fog. The skyline is the cheapest part of the vista: a terrain chunk far away is one
draw with one composite map, while the cost of the low tier is draws of objects. The engine already has the switch
it needs: every terrain chunk manager can have its own distance (`QuadTreeWorld::ChunkManager::setViewDistance`, used
by groundcover; `addChunkManager` turns it into a max LOD level), but object paging never checks its max LOD level.

Option A (page only, no rebake): low `vd: '12288'`, `minSize: '0.03'`; the fog then clears from 9,216 to 12,288 like
mid's. Option B (engine): low keeps objects to 8,192 by distance and draws terrain to 12,288.

## How-to

Files: `play/index.html` (the `TIER` table and the `[Terrain]` block), `apps/openmw/mwrender/objectpaging.cpp`
(`getChunk`), `apps/openmw/mwrender/renderingmanager.cpp` (before `quadTreeWorld->addChunkManager(... mObjectPaging
...)`), `components/settings/categories/terrain.hpp` (`web object distance`), `wasm-build/mp-scenarios/s1068-edge-aa.mjs`
and `wasm-build/drawup.mjs` (poses).

1. **LV1 A:** in the `TIER` table set low to `vd: '12288', minSize: '0.03'`; nothing else (fog follows `__vd` via
   `webfog.hpp`'s clip). Run s1068's low poses and s989/s1283's draw and frame counters on low, A against today.
   Keep A if the low tier's draws rise under 8% and frame p95 under 5%.
2. **LV1 B,** if A costs more: add `float mWebObjectDistance = 0` to the terrain settings; in `renderingmanager.cpp`
   call `mObjectPaging->setViewDistance(mWebObjectDistance)` when it is above 0, before `addChunkManager`; in
   `ObjectPaging::getChunk` return `nullptr` when `lod > getMaxLodLevel()` (the same line as `groundcover.cpp:330`).
   Page: low `vd: '12288'`, `'web object distance = 8192'`. Objects then end at 8,192 inside the fog's first
   quarter (9,216 start) where only the largest would show, so cut them by size first: `minSize: '0.03'` as in A.
3. **Long-view poses** for the haze notes (E1, E3, NH1), computed from the land heights, to add to `drawup.mjs`
   `PLACES` (ground height in brackets; give the eye 128 above it):
   - `isles-north`: Ascadian Isles, cell 3,-6, spot `{ x: 28672, y: -45056, z: 1040 }` (ground 912), yaw 0, pitch
     -1: rows from +3 to 0 degrees end on land at 12.2-13.0 km, -1 degree at 10.3 km, -2 to -5 degrees at 4.3-5.5 km.
   - `redmtn-north`: Red Mountain's north slope, cell 4,6, spot `{ x: 34406, y: 50790, z: 7471 }` (ground 7,343),
     yaw 0, pitch 3: land at 9.0-9.8 km (+3 to -1 degree), 6.9-8.8 km (-2 to -6), 3.3-5.4 km (-7 to -10).
   Run them at 12:00 and 23:00 in Clear (`drawup.mjs` forces `CLEAR` in its `REGIONS`; Red Mountain Region is
   already one) and once in Ashstorm (a second weather constant beside `CLEAR`, the `ChangeWeather` index of
   Ashstorm in `core.weather.records`, and an env switch for it).
4. **A glass pose** for G1: `balmora-mages` turned to a shelf, or the Balmora alchemist; any interior shelf with
   `misc_com_bottle_*` within 300 units (10,293 bottle placements, 99% inside).
5. **Test (LV1):** s1068 `low-balmora-rooftops`: the upper band's sky share from 0.82 to 0.65 or less, the hills'
   outline present (an edge in the band where high has one); `low-seyda-street` unchanged in the near half; s1283's
   low-tier draws and frame p95 within the limits of step 1.

6. **AA on release 5 (OT3-1068, after `e0a2ba654`):** run s1068 on all three tiers. Before reading any frame, grep each
   boot's log for `Failed parsing technique` and `Failed loading shader`: the scenario's boot check reads only the
   `[pp] edge antialiasing on` echo, which printed on release 2c with the pass missing, so it should also fail on
   either line (a check in `bootState`, `wasm-build/edge-aa.mjs`). Then the within-run pairs decide (hard steps down
   15% or more, flat pixels changed 3% or less: `EDGE`). As a cross-check across releases, the "on" frames' hard steps
   should fall below the no-AA numbers in the table above at the same poses (for example high balmora-rooftops under
   about 24 per 1,000 px from 28.1); a figure at or above the baseline means the pass is missing again. Read the zooms
   for hair, the star points (`night-sky-moons-stars.md` N3) and the leaf cards.
7. **Any new `.omwfx` the realism track adds** (the tone curve, SSAO, sharpen, height haze, heat shimmer): the same
   two log lines must be absent on boot, and `server/test/fxlexer.test.ts` walks every shipped technique in both trees,
   so add the file to both `openmw/files/data/shaders/` and `fsroot/resources/vfs/shaders/` before running it. Until
   release 5 ships, a licence header outside the shader bodies silently removes a technique.

**Cost per tier:** LV1 on low only. A: the ring from 8,192 to 12,288 is 1.25x the area of today's disc, at LOD: about
4-8 more terrain chunks (one draw each with its composite map) plus the object paging chunks there, culled at size
0.03 (the measurement in step 1 decides); B: the terrain chunks only. GPU: the far pixels are drawn as sky today,
terrain with one composite map costs about the same. Download: none. Licences: none. Steps 6-7 cost nothing: they are
readings (the AA pass's own cost per tier is s1068's `costSummary`, OT3-1068). **Needs:** A: the engine image
(the page ships in it; no C++); B: an engine rebake. No peer rebuild.
