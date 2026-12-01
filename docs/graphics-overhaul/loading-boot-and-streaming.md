# Loading: every player downloads the free demo's data, and first-frame time

Area: loading. Tickets: OT3-762 (boat-to-Seyda-Neen load, Shipped), OT3-648 (travel hitches),
OT3-482 (urgent prefetch). Priority: **P1** (split the demo data out of `openmw.data`), **P2**
(hitches: they dominate the live `worstFrameMs`).

## Current state

- **`openmw.data` carries the ?nomw demo for everyone.** `wasm-build/link-openmw.sh:341` preloads
  all of `fsroot/` (`--preload-file "$ROOT/fsroot@/"`), and `fsroot/gamedata/` (the free demo, 139 MB
  on disk) is required by the Dockerfile (`Dockerfile:71-74`: the build fails if it is empty). The
  s989 report records the result: `openmw.data` 208,054,062 bytes, **33.7 MB brotli**, beside
  `openmw.wasm` 34.7 MB (5.8 MB brotli). Of the rest, `fsroot/icudt68l.dat` is 28 MB (its trim was
  tried and removed, OT3-240: filtering the built .dat breaks the locale index) and
  `fsroot/resources` 3.1 MB. A multiplayer player with retail data never reads the demo.
- **Every engine bake changes the engine hash**, and the files are served from a versioned directory
  (`play/index.html` ~2460 "openmw.wasm AND openmw.data both resolve through locateFile -> the
  versioned dir"), so after each release every returning player downloads the ~40 MB (brotli)
  again.
- **Boot marks** in the harness (s989, local server, Arc): runtimeInit 5.6 s, first frame 15.8 s,
  joined 18.9 s, released 23.4 s.
- **Live hitches:** `worstFrameMs` p95 ~1000 ms in three of five visible sessions (24 h telemetry,
  2026-12-01); one session had `sfsStallMs` summing 11.4 s. These are streamed-read stalls and cell
  loads, not rendering: the WorkQueue runs inline (`perf-cpu-draw-calls.md` Improvement 4), so a
  NIF parse or a streamed miss blocks the frame.

## Live boot times and the s850/s905 status (added 2026-12-01, second agent)

- **s850 and s905 have never run.** Every stored sweep lists both as `SKIP ... a measurement
  scenario (set MEASURE_ON=1)` (`~/opentes3-work/logs/full-*.out`, `sweep-*.out`, 2026-11-17 to
  2026-12-01), and no `measure-hitches-*.json` or `measure-boatload-*.json` exists on the machine.
  This is by the maintainer's decision: OT3-648 was closed on 2026-11-17 with "lab measurements are
  not a beta gate; this data will come from real users during the beta (server metrics, client perf
  reports)". So the live `[boot]` and `[telemetry]` lines are the loading evidence, and s850/s905
  are for a before/after of a specific loading change (the commands are in `docs/MEASUREMENTS.md`:
  `MEASURE_ON=1 SCENARIOS="s850"` with `MEASURE_NET_KBPS=20000 MEASURE_NET_RTT_MS=60`, and
  `MEASURE_PASSES=area,noarea SCENARIOS="s905"`).
- **Live boots** (read-only `docker logs opentes3-mp` on the VPS, the page's `[boot]` line: ms
  from navigation start; 8 boots since the container started, 2026-12-01 02:59-03:54 UTC):

  | mark | p50 | p75 | max |
  |---|---|---|---|
  | `engineStart` (wasm and `openmw.data` fetched and compiled) | 3.8 s | 18.4 s | 24.5 s |
  | `firstFrame` | 6.5 s | 22.6 s | 27.4 s |
  | `released` (the player holds the controls) | 8.4 s | 33.7 s | 42.8 s |

  Two of the eight boots spent 18.4 s and 24.5 s before `engineStart`: those are cold caches (the
  rest start in 1.5-5.5 s), i.e. the ~40 MB brotli download of `openmw.wasm` plus `openmw.data`.
  Of that, 33.7 MB is `openmw.data`, most of it the free demo nobody online reads. Splitting the
  demo out (Improvement 1) is therefore most of a cold boot's first 20 seconds, on every first
  visit and on the first visit after every release. Two boots also played the intro video
  (`videoStart` to `videoEnd` about 3 s; one released at 42.8 s after a new-character start).
- Multiplayer joins after the first frame take 4.4 s (p50) to 6.3 s (`firstFrame` to `released`
  where `netJoined` exists): connect, sign in, settle.

## Improvement 1 (P1): a separate demo package

Build two packages: `openmw.data` with `fsroot/` minus `gamedata/` (engine resources, ICU, shaders,
scripts: ~31 MB raw, mostly ICU), and `demo.data` with `gamedata/` loaded only on `?nomw` (or served
through the same `/mwdata`-style streaming the retail data uses). Emscripten's file packager can emit
a second package loaded by the page before `main()` only when needed (`--preload-file` into a
separate `file_packager` output, or `--use-preload-cache`).
**Cost:** 2-3 days (link script, Dockerfile, the page's demo path, `server/test/webgpu-build.test.ts`
style test for the link line, s170/s241 first-run scenarios). Download saved: most of the 33.7 MB
brotli on every first visit and every release for every online player (exact figure after the split;
ICU's 28 MB raw compresses well). **Risk:** the demo path breaks if the second package is not loaded
before the engine looks for `/gamedata` (a boot-order test). Multiplayer: none. **Needs:** an engine
rebake (the package is part of it). **Licence:** none (the demo data's provenance is in
`docs/DEMO-DATA-PROVENANCE.md`).

## Improvement 2 (P2): keep resources across releases

Content-address the parts that rarely change (ICU, fonts, the demo package) outside the versioned
engine directory, so a release only re-downloads the wasm/js and the small resources package.

## Improvement 3 (P2): the hitches

Not graphics, but they are what players see as "it stutters": voice-line archive packing
(`docs/PERF-PROFILING.md` open leads), real worker threads for NIF parse, and the existing prefetch
work. Measure with s850 (warm pass) and s905 (boat load) only for a before/after of a change; the
standing numbers come from the live `[boot]` and `[telemetry]` lines (above).
