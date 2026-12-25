# Loading: cell-to-cell travel (doors, travel services, exterior crossings) (pass 256, 2026-12-09)

> **Pass 321:** on live, only 23% of hitches fall in a window with a cell change; 78% have a blocked streamed read, mostly
> while walking and talking. Voice lines lead. See [`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md).

Notes only (OT3-1065). No harness run, no bake. Evidence: code on `b1da83bb4` and the live client
telemetry of 2026-12-01 (`~/opentes3-work/logs/live-chargen-20261201/*.log`, 3055 telemetry windows).
Related: `first-boot.md` (page load to the dock, OT3-1683/1684/1685), `perf-memory-loading-caches.md`
(cache expiry, M1-M3), `loading-boot-and-streaming.md` (OT3-1124 NIF parse off the main thread).

## What we have now

- **Everything is synchronous on the main thread.** The WorkQueue runs inline under emscripten
  (`play/index.html` ~3784), so the page turns off `preload doors` and `preload exterior grid`. A
  door, a travel service or an exterior crossing therefore loads the whole cell (NIF parse, DDS
  read, Bullet shapes, object insertion) behind the loading screen in one blocking call, on the
  render thread.
- **Bytes: streamfs prefetch.** `Scene::prefetchNearbyFiles` (scene.cpp 1749) names to the page
  (`__omwPrefetch`) the model files of (a) every teleport door within `max(preload distance, 3000)`
  of the player or his predicted position (OT3-762: for an exterior landing, the whole grid plus the
  view ring, mode 2 "area") and (b) the next exterior ring. OT3-482: the cell whose loading screen
  just began is fetched urgently, four at a time. The worker then prefetches the textures those
  NIFs carry (`streamfs.js` 545-593).
- **Travel services are not prefetched.** `TravelWindow::onTravelButtonClick` fades out and
  teleports at once; the destination (`ESM::Position` in each row's user data, cell known) is known
  the moment the window opens, but nothing names it. Silt strider, boat, Mages Guild guide, Propylon
  and the intervention/recall spells all land cold. Mark/Recall and Divine/Almsivi Intervention have
  fixed or stored destinations too.
- **Decode.** `imagemanager.cpp`: DDS read by OSG's plugin on the main thread; S3TC is passed
  through when the GPU has it (software decompress only without S3TC, line 251). No worker decode.
- **Upload.** `renderingmanager.cpp` 327: the IncrementalCompileOperation is on, but under
  emscripten it is told to compile up to 1000 objects per frame with a 4 ms minimum, i.e. a freshly
  loaded cell compiles nearly all of it in the first frame after the loading screen (the first-frame
  hitch after every door).
- **Caches.** Engine `cache expiry delay` default 5 s (OT3-1548 `?cacheexpiry=N` A/B, off); NIF
  cache expires at 0; `preload cell cache max = 18` is unused while preloading is off. So walking
  back through the door you just came in re-parses the whole cell. Streamfs keeps bytes (LRU
  48/96/192 x 2 MB, plus the persistent file store), so the repeat costs CPU, not network.

## What stalls (live telemetry, 2026-12-01, tier high)

- 3055 windows: **134 s of streamfs stall in all**, worst single window 4.95 s, 21 windows over 1 s.
- Slow reads: **7 were named by the prefetch, 493 were not** (`sfsSlowPf`). The prefetch is rarely
  late; it is mostly blind. `sfsSlowTop` by file type: BSA members 3889, `.tga` (icons, UI) 1159,
  `.mp3` 874. The BSA misses are meshes/textures inside `Morrowind.bsa` that no NIF prefetch
  covered (travel destinations, creatures and NPC body parts spawned by the peer, lights, items
  dropped by others, and doors farther than 3000 units).
- No per-transition timing exists: there is no `[cell] load ms=` line. The loading-screen time per
  door or trip cannot be read from any log today (see T0).

## The cheapest wins, ranked

| id | change | cost | risk | priority |
|---|---|---|---|---|
| **T0** | Log each transition: `[cell] load from= to= ms= sfsStallMs= parseMs= compileMs=` (Scene::changeCellGrid / changeToInteriorCell, plus the first-frame compile) into the existing telemetry window | ~40 lines C++, rebake; zero frame cost | none | **P1 (measure first)** |
| **T1** | Prefetch travel destinations on window open: TravelWindow::setPtr calls a `prefetchDestination(pos)` that reuses `prefetchGridArea`/`prefetchCellFiles` (mode 2 for exteriors) for every row; also on casting Recall/Intervention (target known) | ~30 lines C++, rebake; background bandwidth only (5-8 destinations x ~10-40 MB on a cold store, all bg-yielding) | none for MP: the client still reads only what it would read anyway | **P1** |
| **T2** | Name actor files too: in `prefetchCellFiles`, add the NPC body parts/creature models of the destination cell's refs (today only statics/door models are named); covers most of the 493 unnamed BSA misses | ~20 lines C++, rebake | none | P1 |
| **T3** | Recently-used cell cache: raise `cache expiry delay` to 60-120 s (page line, no rebake once OT3-1548's A/B shows the heap holds; M1 used-heap first) and give the NIF manager the same expiry, so a door and back is instant | page-only for SceneManager/Image; 1 line C++ for NIF | memory: +100-300 MB on a busy route; low tier keeps 5 s until M1 measures | P2 |
| **T4** | Upload over several frames: drop `MaximumNumOfObjectsToCompilePerFrame` from 1000 to ~64 **only for the first N frames after a cell change** (pop-in fix for camera turns stays) while the loading screen is held for 2-3 extra frames | ~15 lines C++, rebake | short pop-in if released too early; WebGPU path compiles differently (check `?gpu=webgpu`) | P2 |
| **T5** | DDS decode in a worker | large: the image must be a SharedArrayBuffer view handed back to OSG; retail DDS is S3TC passed through, so the CPU decode is mostly header parse + copy. Little gain while S3TC holds | threading in the wasm build | P3 (only for the non-S3TC path, mobile) |
| T6 | Real preloading (WorkQueue threads, pthreads) | very large; the right end state (`preload doors`) | threads under COOP/COEP are available, but OSG/Bullet thread safety in this port is unproven | P3, long term |

## Multiplayer and browser risk

- **Friends arrive at different times.** Every trip is per-client: A (warm store) lands in 2 s, B
  (cold) in 15 s. The peer owns the destination cell already (it runs the anchors), so nothing in the
  world waits for B; but a party traveling together sees B pop in late, and a combat at the landing
  (Balmora strider port ambushes, cliff racers) starts without him. T1 shrinks exactly that gap,
  since both clients prefetch while the dialogue is open. No change to sync: prefetch only moves
  bytes, never state.
- T3 is per tab and does not change what is simulated. T4 must keep the held loading screen until the
  first compiled frame, or the player sees half a cell while friends already move.
- Bandwidth: T1 adds background fetches on a travel window the player may close. The worker's
  yield (background never blocks a game read) bounds the harm; cap it to the rows' landing cells
  (no view ring) on tier low.

## Top recommendation

**T0 + T1 + T2 as one engine change** (one rebake, ~90 lines, zero frame cost): measure each
transition, prefetch travel and spell destinations when they become known, and name actor models in
the cell prefetch. Proof: a scenario that cold-starts (`sfsStore` cleared), opens the Seyda Neen
strider window, waits 20 s, travels to Balmora, and asserts `sfsSlowPf` unnamed = 0 for that
window and the new `[cell] load ms=` under a bound; A/B with `?pfarea=0`-style flag `?pftravel=0`.
T3 is the follow-up once M1 (used-heap telemetry) says the memory is there.

## Filed (pass 257)

T0+T1+T2 filed as **OT3-1697** with the draft `~/opentes3-work/gfx-diffs-combined/t012-travel-prefetch.diff` and the
proof scenario `s1612-travel-prefetch-strider.mjs` (unrun). Recall and Intervention resolve on the cast frame, so their
targets are named once per cell change instead (when the player knows such a spell or, since r2 `t012-travel-prefetch-r2.diff` pass 258, carries a Cast Once or Cast When Used item with the effect;
constant-effect items skipped). The actor gap T2 closes is the skeleton and race skin parts: heads, hair, worn parts and levelled
creatures were already named (OT3-1089).
