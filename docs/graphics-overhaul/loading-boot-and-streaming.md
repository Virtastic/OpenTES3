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
work. Measure with s850 (warm pass) and s905 (boat load); no stored result of either is under
`~/opentes3-work/logs`, so the next agent should find or ask for the latest numbers.
