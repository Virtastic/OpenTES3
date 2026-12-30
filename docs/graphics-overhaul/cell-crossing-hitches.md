# Cell-crossing hitches and loading time on the live site (pass 221, code + logs read)

> **Rebuild (pass 328): step 1 makes it worse, step 2 can make it better.** While both paths exist, arriving chunks are built twice (`GATE-STEP1.md` reports it and does not judge it). It gets cheaper only if objects are kept apart and nothing is merged any more.

OT3-1065 note. Notes only, nothing run (hotfix 13 bake in progress). Read at `58d2fcf4a`.

> **23 December:** the parts of one crossing, and what is made ahead of it after all: [`cell-change-part-by-part.md`](cell-change-part-by-part.md).

## What the live data says

Source: the `[telemetry]` lines in `~/opentes3-work/logs/live-chargen-20261201/` (2026-12-01, 3055 lines, the
pre-hotfix engine; field meanings in `live-telemetry-2026-12-04.md`). Hidden windows dropped; a "crossing" window
is one whose `cell=` differs from the same session's previous line.

| windows | n | worstFrameMs p50 | p90 | max | windows >= 1 s | of those, `sfsStallMs` >= 60% |
|---|---|---|---|---|---|---|
| crossing | 98 | 242 | 1308 | 6849 | 11 (11%) | 4 |
| settling=1 | 7 | 1984 | 1984 | 1984 | 7 | 0 |
| steady | 1911 | 21 | 233 | 4317 | 106 (5.5%) | 13 |

- A crossing is 2x as likely as a steady window to hold a >= 1 s frame, and its p90 is 5x steady's.
- In the >= 1 s crossing windows the median share of the worst frame spent waiting on StreamFS is **0.54**: about
  half of a big crossing hitch is the network/file store, half is synchronous CPU work on the main thread.
- `atlasMs` was 0 throughout (the atlas built nothing in those sessions): not a crossing cost today.
- `[sfs] slow read` lines name texture runs read from `Morrowind.bsa` with `pf=0` (no prefetch had named them) at
  300-760 ms each, plus splash TGAs and music. 2069 misses / 134 s of stall over all lines (as in
  `perf-memory-loading-caches.md`).
- **s1549 (OT3-1556) has never run.** Every proof log lists it as `SKIP (MEASURE_ON=1 runs it)`; there is no
  `measure-cache-crossing.json`. All numbers above are live windows of 5 s, not per-crossing frames.

## What a crossing does today (from code)

In order of the time it costs, best estimate (no per-phase timer exists, see X1):

1. **StreamFS reads of BSA ranges (~50% of a big hitch).** The engine reads blocking, one miss at a time.
   Already mitigated: `Scene::prefetchNearbyFiles` (scene.cpp:1611/1672, `__EMSCRIPTEN__`) names the files of the
   grid around the *predicted* position (`playerPos + velocity * mPredictionTime`) and of teleport doors within
   `max(preloadDistance, 3000)`; the streamfs worker fetches them in two background lanes and scans NIF bytes for
   texture names (streamfs.js:520-593); the urgent path (OT3-482) pulls the loading cell four lanes wide. So
   "prefetch along the heading" **exists**. The leftover misses are what it cannot name or names too late: the
   texture second hop (model -> texture names -> resolve -> fetch is two round trips after the model lands),
   creature/voice sounds, and re-reads after the 5 s cache expiry and LRU eviction (pending C1, OT3-1548).
2. **NIF parse + scene-graph build + collision shapes (synchronous).** The WorkQueue runs inline on emscripten
   (workqueue.cpp:54/96; threaded mode exists behind `OPENMW_WORKQUEUE_THREADED` but deadlocks the event loop on a
   main-thread futex), and the page turns `preload exterior grid` / `preload doors` off because a "preload" would
   be the same full load in the frame that speculated. So every new cell's parse lands in the crossing frame.
   The parsed-NIF cache expires at 0 (pending C1).
3. **Texture decode + GL/WebGPU upload.** DDS (S3TC) uploads compressed where the browser exposes
   `WEBGL_compressed_texture_s3tc`; mip generation and any CPU fallback run on the main thread. The ICO
   (renderingmanager.cpp:335) spreads GL object compile over frames, so first-use program links
   (`webgl2-program-link-stalls.md`) and WebGPU pipeline creation (`webgpu-pipeline-prewarm-plan.md`) add their
   own spikes on a first visit only.
4. **Local map RTT**: 12-32 full-cell draws in 4 frames (pending patch, rank10 / OT3-1526).
5. **Peer cell state round trip.** Not on the critical path of the frame: the client reports the cell change, the
   server answers with nine cell docs (`sendCellStateAround`, connection.ts:2310) after the engine has already
   loaded the cell from the ESM. The cost is a short visual correction (opened doors, taken loot) 1 RTT + Lua
   apply later, and the nine-doc burst (connection.ts:747 exempts it from backpressure). It shows as state
   popping in, not as a frame stall.
6. **Navmesh**: the client navigator's background updater (asyncnavmeshupdater.cpp:367 has an emscripten branch)
   is not on the frame; the sim peer owns NPC AI. Not a measurable share.

## Cheapest improvements not already in a pending patch

Already pending, not repeated here: C1 cache expiry (OT3-1548) + s1549 (OT3-1556), LM1/LM4 local map
(OT3-1526), WebGPU pipeline prewarm plan, program-link notes.

| id | what | effort | expected | risk | rebake |
|---|---|---|---|---|---|
| **X1** (P1, OT3-1676, implemented 2026-12-04, awaiting bake) | Per-crossing timing on the telemetry line, as shipped: `crossN= crossMs= crossSfs= crossNif= crossTex= crossPhys= crossState=` (5 s window deltas, only in a window with a crossing; `crossSfs` is a share of the others). | S | 0 ms; it decides which of X2-X5 is worth doing | none | yes (engine counters) |
| **X2** (P2, OT3-1677) | Texture names with the model, not after it: let the background prefetch resolve texture names from the ESM/NIF name list it already scans, in the same worker pass, and fetch them in the same lanes instead of a second page round trip (streamfs.js:593 -> page `prefetchPaths` -> worker). Also keep `pf=0` texture misses in a per-cell "learned" list (sessionStorage) and name them on the next approach. | S-M | removes the 300-760 ms `pf=0` texture reads; est. -20-40% of a crossing's sfs share | low (more bytes fetched early; the lanes already yield to game reads) | no (page/worker only) |
| **X3** (P3, OT3-1678) | Earlier cell state: send `sendCellStateAround` for the *predicted* next cell when the client's declared position comes within ~1/4 cell of a border on its heading (the server already has position and speed), so the docs are applied before the crossing. | S-M | no frame gain; removes the post-crossing state pop (doors/loot snapping) | low-med: extra docs per client near borders; phase-aware docs must stay per character | no (server only) |
| **X4** (P3, OT3-1679) | A time-sliced pre-parse: instead of the all-or-nothing `preload exterior grid`, parse at most one predicted-cell NIF per frame while frameMs is under budget (an idle-frame budget, e.g. 4 ms), using the files X2 has already landed. | M | the CPU half of the hitch moves to earlier frames; est. -30-50% of a crossing worst frame on warm data | med: memory (cache must outlive the 5 s expiry, ties to C1); adds ms to ordinary frames | yes |
| **X5** (P3, OT3-1679) | Wider lead at speed: `reach = max(preloadDistance, 3000)` is fixed; scale it with speed (levitation, Speed potions, silt strider exit) so the prefetch starts > 1 RTT x files ahead. | S | fewer sfs misses for fast movers only | low | yes |

Not recommended now: real worker threads for the WorkQueue (the known event-loop starvation, a big change); a
parallel texture decode in a worker (DDS is already compressed; the decode share is unknown until X1).

## Which of X2-X5 first (decision rule, from the X1 numbers)

Run `python3 docs/graphics-overhaul/tools/crossing-stalls.py <data dir> --hours 24` on the live logs once the
OT3-1676 engine is live (read-only; prints per renderer/adapter/tier, no session, account, IP or cell). It prints the
share of `crossMs` in NIF parse, textures, physics/navmesh and the rest, the StreamFS wait `sfs` (a share of
`crossMs` that sits *inside* the phases, not a fifth slice), the p90 of ms per crossing and the p90 of `crossState`
ms per crossing, then the pick below:

1. **Nothing** if ms/crossing p90 < 250 ms: crossings are not the hitch, stop here.
2. **X2 / OT3-1677 first** if `sfs` >= 40% of `crossMs` (the crossing waits on the network/StreamFS; the 2026-12-01
   logs suggested about half). Page/worker only, no rebake.
3. **X4 (+X5) / OT3-1679 first** if the CPU part, `nif + tex - sfs`, is >= 40% (warm data still parses inline).
   Needs a rebake; check memory with C1. X5 alone only if the slow bucket is fast movers.
   **Both built in the January session, unmeasured.** X5 is on: from 600 units a second (faster than a run) the next grid's
   files are named six seconds ahead instead of one second and 3,000 units, 6,000 units further at most; on foot nothing
   changes. X4 is off, `?preparse=1`: models and shapes of the next cells, 4 ms a frame, only for a cell whose own files
   and textures are here, not in a frame the ground ahead has used, and let go some seconds after the player turns away. To switch it
   on: s2227 with `S2227_PASSES='|preparse=1'` on low and high (the frame at the border shorter, none before it over
   25 ms) and the memory of s1549's walk no higher after ten borders.
4. Neither reaches 40%: the larger of `sfs` and `nif + tex - sfs` decides, as above. `phys` >= 30% is a new
   finding (navmesh/physics insert) and gets its own ticket instead.
5. **X3 / OT3-1678: not built, and only if `crossState` p90 >= 2 s** (it said 500 ms; read again in the January session).
   On foot there is nothing to hurry for:
   - The page tells the server of the new cell at the line on the map. The engine loads the three new cells 1,024 units
     further on, two seconds at a run. A state that takes less than that is applied before its cells are to be seen.
   - It is not lost by coming early: `prefetchNearbyFiles` has read the new cells' lists of things some 2,000 units before
     the line, so doors, locks and chests are found and changed. Whoever shortens its reach (3,000) breaks this.
   - What can still be seen changing is behind a door or after a jump, and there the server cannot guess the place.
   - Sending early is not free of effects: `sendCellStateNow` counts as an arrival (traffic, greetings, calmed fights,
     debts paid back), so a guess that was wrong would do these for a cell nobody came to.

Read it per adapter class and tier too: if one bucket (say `webgl2 intel low`) flips the pick, build for the bucket
holding most crossings. `crossState` on the telemetry line is a plain integer, the window's ms delta (the page
splits objects.lua's `n:ms` and prints only `d('sms')`), so `deploy/mp-health.py`'s sum is ms and correct;
crossing-stalls.py divides it by `crossN` for the per-crossing figure.

## Proof

X1 first; then s1549 (`MEASURE_ON=1 SCENARIOS="s1549"`) default vs each change: per-crossing worst frame and p95,
`sfsMiss`/`sfsStallMs` per crossing. After a deploy: the share of crossing windows with `worstFrameMs >= 1 s`
(11% on 2026-12-01) and its p90 (1308 ms) from the live query in `live-telemetry-2026-12-04.md`.
