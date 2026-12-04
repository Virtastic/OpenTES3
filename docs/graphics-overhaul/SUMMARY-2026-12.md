# Graphics overhaul: summary for the maintainer (December 2026, passes 42-87)

This page is the short version. The details are in the linked notes, in `INDEX.md` (the ranked list) and in `SESSION-LOG.md` (one section per pass). Times are milliseconds per frame (ms). The gains are estimates ("est.") from the frame profiles of 1 December on the A750 laptop; the batch in section 5 measures them. At 60 fps a frame has 16.7 ms, so 1 ms is about 6% of it. This is research only: no engine code was changed by it.

## 1. What we found
- **Most of the frame time goes to CPU work, not the GPU.** The engine spends several ms a frame on bookkeeping that is slow in the browser: locking reference counts, sending every shader setting again each frame (a "uniform" is a value handed to a GPU shader), and rebuilding light groupings. Eight fixes together save **est. 5.6-7.5 ms a frame on WebGL2 and 4.5-6.9 ms on WebGPU**, with no change to the look (`INDEX.md`, "Per-frame CPU savings").
- **Laptops with integrated GPUs land on the "high" tier.** The tier is chosen from RAM and CPU cores; the GPU is never checked. A live Intel UHD laptop got 4096-pixel shadows and froze for 2 s until Windows reset the GPU (OT3-1499). See `perf-integrated-gpu-shadow-cap.md`.
- **Windows' shader compiler (FXC) refused the WebGPU edge-smoothing shader** (OT3-1498). A scan of all 165 shipped shaders found only that one and the bloom blur at risk. See `renderer-fxc-shader-compat.md`.
- **Fades never reached the screen on the web.** Invisibility, Chameleon, ghosts, distance fade-in and the fades inside spell effects all drew fully solid (OT3-1538). Related problems:
  - Colour-animated effects share one colour across every copy (OT3-1540).
  - The see-through image under the water surface gets fog it shouldn't (OT3-1541).
  - Two small default-material differences from desktop (OT3-1542).
  - See `actors-invisible-after-cell-reload-ot3-1453.md` and `renderer-web-fixed-function-state-audit.md`.
- **Upstream OpenMW has fixes we can take.** The biggest draws water without rendering the whole scene a second time (est. 1.5-4 ms wherever water is in view). There is also a bundle of small LOD, sky and mesh fixes. See `upstream-refraction-rtt-removal.md` and `upstream-rendering-since-fork.md`.
- **Smaller issues, each with a spec ready:**
  - Blocky UI text and inventory doll on HiDPI screens (`ui-hidpi-gui-scale-text-icons.md`, `ui-inventory-doll-hidpi-aliasing.md`).
  - A seam in the distant land where the terrain detail changes (`terrain-composite-map-lod-border.md`).
  - Lamps that vanish past the loaded area (`paging-lamps-banners-beyond-active-grid.md`).
  - A minimap stutter at every cell crossing (`perf-local-map-rtt-cell-crossing.md`).
  - Kinks in the dawn and dusk colours (`sky-time-of-day-colour-curves.md`).
  - A fake sun glint on cave water (`water-interior-fake-sun-glint-lamps.md`).
  - A blocky coastline on the world map (`ui-world-map-blocky-coast.md`).
- **Memory and loading (passes 83-87, `perf-memory-loading-caches.md`).** Three gaps, each now has a fix or a way to measure it:
  - We cannot see how much memory a player really uses: the live figure is always 1536 MB, the starting size. OT3-1547 adds the real used and peak figures to the telemetry (`370c15962`).
  - Meshes are thrown away 5 s after you leave a cell, so walking back reloads them and stutters. OT3-1548 adds a test switch, `?cacheexpiry=N` (`7f7c59cc6`); scenario s1549 walks back and forth to measure it (OT3-1556).
  - A cold first load takes up to 24 s (3 s typical). OT3-1549 splits the boot time into download, compile and data wait (`167e852b7`), so we know which part to attack.
  - All three are page changes, off or invisible to players, and need the next engine image.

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
| 1 | CPU savings bundle (OT3-1162/1507, 1510, 1513, 1514, 1506, 1503, 1502, 1505). Smallest pieces first (WT1, SG1, BR1: they need no relink). | est. 5.6-7.5 ms WebGL2, 4.5-6.9 ms WebGPU; no look change | M overall |
| 2 | Make integrated GPUs safe (OT3-1499, 1134, 1074, 1500): 2048-pixel shadows and a shorter view distance on them, check the GPU when choosing the tier, a watchdog on the first frames | stops the 2 s freeze and GPU reset | S-M |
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
- **The 68 "LOOK CALL:" tickets (`look-calls.md`).** Seven can be answered now, with no new frames:
  - Three have stills already (OT3-1283 and 1304, edge smoothing; OT3-1288, the lamp reach you see live today).
  - Seven "the original never had this" ideas are described in plain words with reference images, as yes or no in principle: water splashes (1207), blood on the ground (1233), the game's loading paintings (1237), Dwemer steam (1350), underwater wobble (1359), animal eyeshine (1412), a shadows slider (1273). A no cancels the ticket and saves its work.
  - Seven more get stills from page switches with no engine code (batch items 32-38). The other 51 wait for their feature to be written.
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
- **Not in the batch:** s1545 and s1546 prove the hotfix 9 fades (the coordinator's scenarios). The boot split (OT3-1549) needs no run: it is read from 20 or more real cold boots after the next deploy. (s1547 and s1548 belong to OT3-1063, not to graphics.)
