# Memory, resource caches and boot time (pass 83, 2026-12-04)

Notes only (OT3-1065). No frame profile covers these; the evidence is code plus the live client
telemetry of 2026-12-01 (`~/opentes3-work/logs/live-chargen-20261201/*.log`: 8 `[boot]` timelines,
3073 telemetry lines, tier high). No harness run was made.

## What we have now

- **Heap.** `wasm-build/link-openmw.sh`: `-sINITIAL_MEMORY=1610612736` (1.5 GiB), `ALLOW_MEMORY_GROWTH=1`,
  `MAXIMUM_MEMORY=$OMW_MAX_MEMORY` default 16 GiB, `MALLOC=mimalloc`. (The comment above it still says
  "8GB on wasm64"; the value is 16 GiB. Fix the comment when touched.)
- **Memory watch.** `play/index.html` MEMWATCH: `heapMb` = `wasmMemory.buffer.byteLength`; budgets
  low 2048 / mid 3072 / high 4096 MB, marked "PROVISIONAL".
- **Tiers.** `play/index.html` TIER table: streamfs LRU 48 / 96 / 192 slots of 2 MB (96 / 192 / 384 MB JS-side).
- **Resource caches.** The page never sets `[Cells] cache expiry delay`, so the engine default **5 s**
  applies to SceneManager templates, ImageManager and BulletShapeManager (`components/resource/resourcesystem.cpp`
  `setExpiryDelay`), and the NifFileManager expires at **0**. The page turns off `preload doors` and
  `preload exterior grid` (the WorkQueue is synchronous on this build) and sets `preload cell cache max = 18`.
- **Downloads.** `openmw.data` 205 MB raw / 33.5 MB br; `openmw.wasm` 34 MB / 5.7 MB br. Retail data streams through
  `play/streamfs.js` (2 MB chunks, a file store `sfsStore=file`, a cell prefetch).
- `perf-budget.md` has frame-time budgets only. **It has no memory budget.**

## (a) Peak memory per tier against the budget

**Not measurable today.** Every one of the 3073 live telemetry lines reads `heapMb=1536`. That is the initial
memory: the buffer never grew in sessions of up to 75 min. So the real use is under 1.5 GiB on high. The
budgets (2-4 GB) are never reached, and they say nothing about what is actually used. On low (deviceMemory
4 or less) the tab commits 1.5 GiB of wasm memory at boot plus 96 MB of LRU, whatever the scene needs.

- **M1 (P1, OT3-1547):** report the used heap (mimalloc `mi_process_info`, or `mallinfo`) as `usedMb`/`peakUsedMb`,
  then write per-tier memory lines in `perf-budget.md` from it. Zero frame cost; relink and rebake.
- **M2 (P3, after M1):** if low's measured peak sits well under 1 GiB, start low with a smaller memory
  (the page can hand `Module.wasmMemory` in, or a second link). That gives a lower commit on 4 GB machines.
  It is risky with pthreads and mimalloc, so do it only on M1's numbers.

## (b) Cache expiry and re-loads at cell crossings

The chain: a cell unloads, so its meshes and textures lose their last reference. 5 s later
`updateCache` drops them. Because preloading is off, turning back across the border or stepping in and out
of a door reloads them **on the main thread**. The NIF is parsed again (the parsed-NIF cache expires
at 0), and the bytes come from streamfs. On high the streamfs LRU is full (192/192) with 157-274 evictions
per session, so a re-read often goes back to the file store. The largest stall seen in one telemetry
interval was 4.95 s. Over all lines there were 2069 misses and 134 s of stall. The `[sfs] slow read`
lines (630-817 ms) are town meshes (`ex_hlaalu_*`) and creatures (`shalk`, `azura`).

- **C1 (P2, OT3-1548):** add a page switch, `?cacheexpiry=N`, and A/B 5 / 30 / 60 s on a back-and-forth
  crossing and a door loop. Measure the crossing frame p95/max, `sfsMiss`/`sfsStallMs` and the used heap (M1).
  Make it the default on mid/high only within the memory budget; low stays at 5. This is a page change
  with no rebake. It is a likely hitch cut at zero steady-state frame cost.
- **C2 (P3, note only):** the streamfs comment "high:384 is headroom" is out of date. 384 one-MB slots became
  192 two-MB slots (the same 384 MB). Live sessions still evict on high. Measure the eviction cost against
  `lru=256` in the same C1 batch before changing the defaults.
- Once the WorkQueue has real workers, both preload switches flip (see the page comment). C1 matters less after that.

## (c) Boot to first frame

The `[boot]` marks are ms since the page script ran; n = 8 live boots:

| phase | median | max |
|---|---|---|
| script to engineStart (fetch openmw.data/.wasm + compile) | 3.2 s | **24.3 s** (cold) |
| runtimeInit to firstFrame (ESM load, first cell) | 2.5 s | 4.8 s |
| netConnecting to netJoined | 1.8 s | 2.3 s |
| netJoined to released (settle/warm) | 2.5 s | 2.6 s |
| total to released | 8.4 s | 42.8 s (one with the intro video) |

The cold download plus compile is the only phase that varies 10x. Everything after it is about 7 s and steady.

- **L1 (P2, OT3-1549):** split engineStart into `dataFetched` and `wasmCompiled` marks. Find what in
  `openmw.data` the first frame does not need and stream it lazily. Overlap the wasm compile with the data fetch.
- **L2 (P3):** the 2.5 s settle after the join. Check what it waits for (`settleWarm`) before cutting anything.
  It exists to hide pops, so this is a look call.

## Priorities

M1 (P1) first, because C1 and M2 need its numbers. Then C1 (P2, page only, can ride the next batch) and
L1 (P2). C2, M2 and L2 are P3. None of them changes the look.
