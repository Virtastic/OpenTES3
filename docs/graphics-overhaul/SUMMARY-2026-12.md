# Graphics overhaul: summary for the maintainer (December 2026, passes 42-139)

## Decide these, in order (pass 171; all eight patches + six look diffs stack clean on 53d5cde80)
1. **Apply rank1 + rank2** (perf est. -5.6..-7.5 ms WebGL2; iGPU boot hang, FXC check). No look change. Yes/no.
2. **Apply rank5 + rank6 + rank6b** (dawn/dusk ease; vanilla fog, lamps, clamps; indoor pool glint). Same bake as 1. Yes/no.
3. **Apply rank7 + rank10** (sharp HiDPI HUD; minimap drawn once per crossing). Engine rebake. Yes/no.
4. **OT3-1283 AA threshold** for rank3 (harness only): fail a view at >3% AND >12 levels (default), or >4% alone?
5. **TD2:** mix sky colours in linear light, yes or no (not in any patch)?
6. **Pair verdict and sky (OT3-1450):** (a) drop top fifth, (b) report sky band apart (recommended), (c) as is?
7. **Six optional look diffs** (off by default, flag each): 1237 splash `?splash=1`, 1273 shadow choice
   `?shadowslider=1`, 1288 lamp reach `?lampreach=`, 1359 underwater wobble `?uwwobble=1`, 1350 Dwemer steam `?dwsteam=1`,
   1233 ground blood `?blooddecals=1` (last in the stack, softer than planned). Yes/no each; brief at the top of `look-calls.md`.
   All 14 diffs stack clean on 53d5cde80 (pass 171; rank1 refreshed for OT3-1642's page edit).
8. **Bake slot** for 1-3 and any yes in 7 (one engine + WGSL rebake + peer build), then the proof runs and `gfx-batch.sh --post`.
Already applied as bug fixes (next bake/sweep proves them): OT3-1220 friends' blood, both halves; OT3-1202 blood on the body.
Every item has an off flag; a failed parity run turns one flag off, never reverts a patch.
One page per patch: `APPROVE-PATCHES.md`. Everything below is background.

This page is the short version. The details are in the linked notes, in `INDEX.md` (the ranked list) and in `SESSION-LOG.md` (one section per pass). Times are milliseconds per frame (ms). The gains are estimates ("est.") from the frame profiles of 1 December on the A750 laptop; the batch in section 5 measures them. At 60 fps a frame has 16.7 ms, so 1 ms is about 6% of it. This is research only: no engine code was changed by it.

## 0a. New in passes 119-125
- **Two bug fixes merged for hotfix 10** (no approval needed): OT3-1601, alpha-tested foliage under MSAA on both
  renderers (c15bc2b0f, `renderer-msaa-alpha-test-foliage.md`); OT3-1450, black wall panels from atlases mistaken for
  each other (281a3556c, `renderer-atlas-shared-state-black-holes.md`).
- **s90's +25% draws explained on paper:** the two shadow cascades and 4096 shadow distance of OT3-1048 (b342a04af)
  draw shadow casters twice and farther. Batch item 41 confirms it; then s90's baseline is updated (draft ready).
- **Harness fix OT3-1604 (e6e85f366):** scenario knobs like `OMW_PERF_REBASELINE` now reach the container; s90 takes
  `S90_QUERY` for A/B runs.
- **The six approval patches still apply cleanly** on today's head (dd127b1d3); `APPROVE-PATCHES.md` is current.

## 0. New since the last summary (passes 88-112): two patches ready for your yes
Both patches are files in `~/opentes3-work/gfx-diffs-combined/` (with a README each). They are checked, not applied: nothing changes in the game until you say "apply". Each item can be switched off by a page flag without a rebuild, so one bad item never blocks the rest.

- **`rank1-all.diff`: six CPU savings (rank 1 below), est. 5.6-7.5 ms a frame on WebGL2 and 4.5-6.9 ms on WebGPU, no look change.** 23 files. The six: WebGPU draw timers off in production (WT1, `?wgperf=0`), skip re-binding an unchanged WebGPU state (BR1, `?wgfastbind=0`), stable light groupings (SG1, `?lightsets=0`), cheaper WebGL2 calls (GG1/GG2, `?glglue=0`), one sound-position update per frame instead of one per sound (AU1, `?alglue=0`), and the WebGL2 shader-setting walk (UA1, `?glleaf=0`). UA1, the biggest piece (est. 2.5-3 ms), was written in three steps (passes 106-108): shared fast code, a WebGL2 version of it, and a page hook that starts it before the game makes its viewer. All host tests pass (over 1.7 million checks, 0 failed). **Needs from you:** approve applying it. Then one engine rebake and the parity runs listed in its README (picture and sound must match with each flag off and on) before it ships.
- **`rank2-all.diff`: integrated-GPU safety, GPU telemetry, the shader-compiler check.** 6 files; applies with or without rank 1.
  - Laptops with integrated graphics get 2048-pixel shadows and a shorter view distance (`?igpucap=0` turns it off). This prevents the first 2 s freeze and GPU reset (OT3-1499). The Arc A750 is correctly seen as a desktop GPU, so the harness is not capped.
  - Telemetry reports the GPU class (integrated, desktop, software, Apple), so frame times can be read per GPU kind.
  - The WebGPU shader bake fails if a shader would be refused by Windows' compiler (FXC), so OT3-1498 cannot come back (OT3-1500).
  - **Needs from you:** approve applying it. Page and tooling changes; the telemetry part also needs the next server image.
- **Stale WebGPU shaders found and fixed (passes 111, `a0fb5f0a1`).** The converted WebGPU shaders are not in git and the image build copied whatever the build machine last made. The main checkout's copy was from before the OT3-1498 fix, so a WebGPU build could ship the three shaders Windows refuses. The coordinator rebaked them (all 240, none refused) and merged: the production build now always remakes them, the image check refuses the three known-bad shaders, and a test catches a stale copy. Nothing more needed from you.
- **Prototype effects made Windows-safe on paper (pass 112, `renderer-fxc-prototype-shaders.md`).** The FXC check found six problem shaders in the not-yet-shipped effects: ambient occlusion (3), sun rays (1) and eye adaptation (2). The note gives the exact shader edits; the picture stays the same. They matter only if those effects are ever turned on.
- **Smaller:** a ready port list for the upstream LOD/sky/fog bundle (OT3-1530, pass 89); the WebGPU sky needs no special path (pass 90); a consistency audit fixed 24 stale states and sums (pass 91); `gfx-batch.sh` now refuses to start beside a running sweep, after pass 93 started one item by mistake (item 6 must be re-run, pass 94); ranks 1-10 re-checked against today's code (passes 95-96).

## 1. What we found earlier (passes 42-87, details in `INDEX.md`)
- **Most frame time is CPU bookkeeping, not GPU work** (reference counts, shader settings resent every frame, light regrouping). The rank 1 fixes target it.
- **Integrated-GPU laptops land on the "high" tier** because the GPU is never checked; one froze 2 s and reset (OT3-1499). Rank 2 fixes it.
- **Windows' shader compiler refused the WebGPU edge smoothing** (OT3-1498, fixed in hotfix 9).
- **Fades never reached the screen on the web** (Invisibility, Chameleon, ghosts, spell fades; OT3-1538, fixed in hotfix 9). Small follow-ups with specs: OT3-1540, 1541, 1542.
- **Upstream OpenMW fixes to take:** water without a second scene render (est. 1.5-4 ms, OT3-1529) and a bundle of LOD, sky and fog fixes (OT3-1530, port list ready).
- **Smaller specs ready:** HiDPI UI text and doll, a distant-land seam, far lamps vanishing, a minimap stutter at cell crossings, dawn/dusk colour kinks, a fake sun glint on cave water, a blocky world-map coast.
- **Memory and loading:** real memory use, mesh cache length and cold-boot split are now measurable (OT3-1547/1548/1549, page changes in the next engine image).

## 2. Already fixed, shipping in hotfix 9
| ticket | what players get | proof |
|---|---|---|
| OT3-1538, runtime alpha (`82dc48752`) | Invisible and Chameleon friends, ghosts and spell effects fade as on desktop: the fade value now reaches the web shaders. | Unit test; scenario s1545 (a friend photographed solid, at Chameleon 50, invisible). |
| OT3-1538, shared uniform (`9f5cc2bc3`) | One fading object no longer fades every copy of the same mesh (two ghosts in one tomb, two players casting the same spell). Each copy gets its own fade value. | Unit test; scenario s1546 (two casts 0.5 s apart, each must match its solo curve). |
| OT3-1498 (`a349d66a8`) | WebGPU works on the Windows machines whose shader compiler refused edge smoothing. A broken shader now falls back to WebGL2 at once. | Unit tests over every shipped shader. |
| OT3-1499 (`712d070bf`) | A browser whose GPU hung once stays on WebGL2 for 14 days. | Unit test. |

Still open from OT3-1499: the *first* hang. Rank 2 below is what prevents it.

## 3. What to build next (ranked)
Effort: S = a day or less, M = a few days, L = a week or more.

| # | what | gain | effort |
|---|---|---|---|
| 1 | CPU savings bundle (OT3-1162/1507, 1510, 1513, 1514, 1506, 1503, 1502, 1505). Six of them are ready as `rank1-all.diff`; refcount (1162/1507) and FL1 (1505) are still specs. | est. 5.6-7.5 ms WebGL2, 4.5-6.9 ms WebGPU; no look change | M overall |
| 2 | Make integrated GPUs safe (OT3-1499, 1134, 1074, 1500): ready as `rank2-all.diff` (cap, telemetry, FXC check); the first-frames watchdog is still a spec | stops the 2 s freeze and GPU reset | S-M |
| 3 | Finish the edge-smoothing checks (OT3-1068 and its detectors) | 31-50% fewer jagged edges; already live | S |
| 4 | Water without the second scene render (OT3-1529) | est. 1.5-4 ms on coasts and in Vivec | L + a look call |
| 5 | Lights popping between dark and light at night (OT3-1106, 1105) | find the cause of the visible pops | runs only |
| 6 | Night colour banding and tone (OT3-1110, 1515) | smoother night skies and dusk | S-M + look calls |
| 7 | Bring back the original game's fog and light limits and distances (OT3-1194, 1269, 1171, 1188, 1326, 1312, 1517) | Morrowind's own interior fog, lamps, sea glow and underwater range; zero cost | S each |
| 8 | Sharp UI on HiDPI screens (OT3-1521, 1519) | crisp text, icons and doll; no per-frame cost | M |
| 9 | Fewer draws for NPCs, and lamps kept when there are too many lights (OT3-1108, 1114, 1071, 1049, 1191) | fewer draws in towns; lamps not dropped for water lights | M |
| 10 | Distant land and lamps, minimap (OT3-1394, 1406, 1526, 1530) | no terrain seam, far lamps visible, est. 1-3 ms less stutter at cell crossings | S-M each |

Three more, each S with its spec ready: OT3-1540, 1541 and 1542. Every item has to fit `~/opentes3-work/perf-budget.md`: at most +2 ms on high, +1 ms on mid, and 0 on low.

## 4. Look decisions for you (after the stills land)
- **OT3-1529:** the shoreline changes slightly with the faster water. Is that acceptable for 1.5-4 ms back?
- **OT3-1110:** a "filmic" tone curve (gentler bright and dark ends) is built and switched off. Keep the vanilla look, or switch it on?
- **OT3-1515:** blending the dawn and dusk colours correctly makes the fog less brown. Is that still Morrowind?
- **OT3-1157:** surface detail (normal and gloss maps) generated in the browser from the original textures. Yes on mid and high?
- **The 68 "LOOK CALL:" tickets (`look-calls.md`).** Three already have stills (OT3-1283, 1304, 1288). Seven "the original never had this" ideas can be a yes or no in principle now: water splashes (1207), blood on the ground (1233), loading paintings (1237), Dwemer steam (1350), underwater wobble (1359), animal eyeshine (1412), a shadows slider (1273); a no cancels the ticket. Seven more get stills from batch items 32-38; the other 51 wait for their feature.
- **Not about looks:** OT3-1131 (product decision), OT3-1129 (grass: buy a licence or generate it), OT3-1158 (upscaled textures: legal call).

## 5. What the pending run batch will decide
About 40 harness runs. The commands are in `SESSION-LOG.md` (pass 56 on) and in `~/opentes3-work/gfx-batch.sh`; `gfx-batch-read.mjs` reads each result. The coordinator runs them after hotfix 9, from a fresh pinned worktree. Items 35-37, 39 and 40 need the next engine image (`GFX_BATCH_NEXT=1`).
- **Water (item 25):** saving >= 1.5 ms keeps OT3-1529 at rank 4; under 0.8 ms drops it out of the top 10.
- **Light pops (items 1-4, 23-24):** whether the cause is shadows, the light limit or the tone, and whether lamps are lost to water lights.
- **Low tier (items 26-27):** whether edge smoothing and dithering stay on for low-end machines.
- **NPC draws (item 22):** build OT3-1114 if NPCs are >= 25% of town draws; drop it if they are < 10%.
- **Textures (items 6-7):** whether mipmaps and the texture atlas save what they promised.
- **Ranks 8 and 10 (items 10, 14, 16-21):** their cost and before/after pictures.
- **Stills for section 4 (items 5, 11, 12, 29-31).**
- **Look-call stills (items 32-38):** the three shadow-slider stops (32, OT3-1273), interiors without actor shadows (33, OT3-1178), the waterline with the faster water (34, OT3-1529), exponential fog (35, OT3-1172), softer lamp falloff (36, OT3-1169), a lifted night horizon (37, OT3-1351/1267) and today's haze against none (38, OT3-1225).
- **Memory per tier (item 39, OT3-1547):** if a low-tier machine peaks under 768 MB, a smaller-memory build for low is worth specifying; at 1024 MB or more it is dropped.
- **Mesh cache (item 40, OT3-1548, scenario s1549):** 5 s today against 30 s, 60 s and a bigger file cache. A setting is adopted if crossing stalls fall by 30% or the worst frames by 20%, for at most 256 MB more memory.
- **Rank 1 parity runs (after an approved apply and one engine rebake):** the flag-off/flag-on checks in `rank1-all.diff`'s README, then one 2-minute frame profile per renderer; this measures the real savings.
- **Item 6 is void** (started by mistake beside a sweep in pass 93): re-run it in the batch.
- **Item 28 (ghost and range-edge fade stills, draft s1550)** rides with s1545/s1546.
- **Not in the batch:** s1545 and s1546 prove the hotfix 9 fades (the coordinator's scenarios). The boot split (OT3-1549) needs no run: it is read from 20 or more real cold boots after the next deploy. (s1547 and s1548 belong to OT3-1063, not to graphics.)
