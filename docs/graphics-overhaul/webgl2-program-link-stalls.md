# WebGL2 first-use program link stalls (and a counter parallel to OT3-1649)

OT3-1065 note (pass 183, 2026-12-04). Notes only: nothing here is applied. Read at `d0109d1f7`.
Companion of `webgpu-pipeline-prewarm-plan.md` (WebGPU's lazy sync pipelines, OT3-1649).

## What we have now

- **OSG links every program synchronously and asks for the result at once.**
  `osg/Program.cpp` `PerContextProgram::linkProgram()` (~line 803) calls `glLinkProgram` and then
  `glGetProgramiv(GL_LINK_STATUS)` on the next line, followed by the uniform/attribute
  reflection (`glGetActiveUniform`, `glGetUniformLocation`). In the browser every one of those queries
  makes the GPU process finish the compile and link before JS gets an answer. The program
  binary path (`glProgramBinary`) does not exist in WebGL2.
- **Programs are created lazily.** `ShaderManager::getProgram()` (`components/shader/shadermanager.cpp:1031`)
  builds one `osg::Program` per (vertex, fragment) pair the first time a define set is asked for. The
  link happens on the first `Program::apply` (`Program.cpp:486`, `needsLink() -> compileGLObjects`), which
  is during the first draw, unless something compiled it first.
- **The ICO already pre-links some of them.** `renderingmanager.cpp:~301` installs an
  `IncrementalCompileOperation` on web too (1000 objects a frame, 4 ms minimum budget), and the
  loading screen drives it (`loadingscreen.cpp:157-342`). Its StateSet compile calls
  `Program::compileGLObjects`, so the programs on preloaded cell StateSets link during the loading
  screen. They still link synchronously, but the stall lands on a loading frame. Anything that
  reaches the scene after that misses it: actors and equipment that spawn in view, spell effects, blood,
  the first weather or water state, the first menu, the first interior lighting variant. Those link on
  their first draw, mid-game.
- **`KHR_parallel_shader_compile` is not used.** It is in emscripten's list of extensions it enables
  by default (`play/openmw.js`), so the browser turns it on, but nothing ever polls
  `COMPLETION_STATUS_KHR` (0x91B1). OSG queries `LINK_STATUS` right after it links, which cancels
  the benefit. `grep` finds no use in `openmw/`, `wasm-build/`, or in `osg-emscripten.patch`.
- **No counter.** The `[telemetry]` line (`play/index.html:1272`) carries WebGPU's
  `pipelinesNew=`/`pipelineMs=` (`index.html:575`, OT3-1649 `fefecc928`), but has nothing for WebGL2
  programs. No harness log shows a link time.

## Measured from existing logs

There is no link counter, so this uses the next-best signal: the `omw-shaderlog/1` captures in
`~/opentes3-work/logs/*-evidence/shaders-*-gl2-*.json`. They list every shader key (file + define
set) compiled since boot. Each program has exactly one fragment shader, so the fragment count is a
lower bound on the program count.

| capture | shader keys | vert | frag (>= programs) |
|---|---|---|---|
| ab-gl2 balmora (`b7c67860`, `1d7e11cf`) | 47 | 18 | 29 |
| ab-gl2 vivec | 49-51 | 19 | 30 |
| ab-gl2 seyda neen | 53 | 21 | 32 |
| gui-gl2 (menu only) | 39 | 14 | 25 |
| depth / pp live / pp msaa | 53 | 21 | 32 |
| s992 walk-a (two runs) | 53-55 | 21-22 | 32-33 |

- That is **about 30-35 programs from boot to the first exterior cell**, and **25 of them exist
  before any cell** (the menu, the eight `shadowcasting.frag` alphaFunc variants that the
  ShadowManager makes at start-up, and the post-processing). A second cell adds only **2-6**
  programs (seyda neen to walk-a: +1 frag). WebGPU makes 14-70 pipelines at warm-up (pass 176),
  because a pipeline also bakes in blend, depth and the vertex layout. WebGL2 has far fewer
  objects to make.
- Cost per link. ANGLE on D3D11 (Windows): about 5-40 ms for an OpenMW object shader with
  lighting and shadows, since the HLSL compile is the slow part. Mesa and Metal: about 2-15 ms.
  These are typical figures, not measured on our shaders. So the stall a player sees in the
  game is a handful of links, roughly **10-150 ms once**, when a new kind of object first shows.
  That is the same order as one dropped frame burst, not the 2-45 s WebGPU outliers. Most of the
  ~30 links fall in the boot and the loading screen.

## Can WebGL2 prewarm during loading?

Yes, and more cheaply than WebGPU:
1. **Parallel link (P1 candidate, effort S-M).** In `osg-emscripten.patch`, split
   `linkProgram()` in two. Call `glLinkProgram` and return. On a later apply, poll
   `glGetProgramiv(COMPLETION_STATUS_KHR)` (1 when the extension is missing), and only when it is done
   read `LINK_STATUS` and do the reflection. Until then, skip the draw (one frame without the
   object, the same trade WebGPU's async plan makes). With the ICO and the loading screen this
   lets ANGLE compile across its worker threads while the loading bar moves.
2. **Loading-screen prewarm list (P2, after the counter's data).** At boot, ask `ShaderManager`
   for the known-common define sets (the shaderlog keys above; keep a list file the harness
   regenerates), and link them with the parallel path while the main menu is up. About 30 programs,
   so the list is small and stable. Risk: define sets drift with settings (shadows, normal maps,
   per-pixel lighting), so the list must be keyed by settings. A stale entry costs only one wasted
   link.
3. Not possible: program binaries and a pipeline cache. WebGL has no `glProgramBinary`. The
   browser's own shader cache (Chrome's GPU disk cache) already makes the **second** visit cheap,
   so the first session after an engine update is the case that matters.

Browser and multiplayer risk: (1) changes draw timing by at most a frame for an object whose
program is still linking. That is invisible to other players and does not touch the sim. A
regression would show as a missing object, so a test must assert that the draw does happen within N
frames. No new assets. The change goes in an OSG patch, which needs a deps rebuild (osg) and an
engine rebake.

## Counter proposal (parallel to OT3-1649)

- In the same OSG patch, wrap `linkProgram()` with `emscripten_get_now()` and add two globals:
  `programsLinked` (a count) and `linkMs` (the time spent inside link + `LINK_STATUS` +
  reflection, which is where the wait happens). Also count `postWarm` links, made after the first
  600 frames with no link, the same rule as WebGPU's `PipelineStats`.
- Export them as `Module.__omwGlPerf = {programsNew, linkMs, maxLinkMs}` (window deltas, as
  WebGPU's `pipelinesNew` are), and add one clause next to `index.html:575`:
  ` programsNew=<n> linkMs=<x.x>`, sent only when non-zero. Players and the dashboard then read
  the stalls the same way on both renderers.
- Cost: two `emscripten_get_now()` calls per link (~30 a session). Zero per frame.
- This does not need a test hook, so it can ship in production bakes. Effort S. It needs a deps
  (osg) rebuild and an engine rebake.
- Decision rule for (1) and (2): build the parallel link if live `linkMs` shows windows over 50 ms
  after warm-up. Otherwise the ICO already covers it, and WebGL2's link stalls drop off the list.

Priority: counter P2 (cheap, closes a blind spot on the default renderer); parallel link P2
pending the counter; prewarm list P3.

## Pass 184: the counter as an exact diff (page only, no OSG rebuild)

- Diff: `~/opentes3-work/gfx-diffs-combined/webgl2-link-telemetry.diff` (play/index.html + server/test/glperf.test.ts).
  `git apply --check` clean on `8ec2af635`. Not applied.
- **Where:** not in OSG and not in the engine. The page already wraps the game's WebGL2 context
  (`omwGlPerfInstall`, OT3-1074) for draws/progs/texb, and emscripten's GL calls go through that object.
  The diff wraps two more methods there: `linkProgram` (count one `programsNew`, time the call) and
  `getProgramParameter(p, LINK_STATUS)` (the first query after a link; the wait lands there, OSG asks it on
  the next line). Both times add up per link into `linkMs`; the slowest link of the window is `linkMaxMs`
  (reset each window like `gpuMaxNs`). Later queries and other pnames pass through untimed. A WeakMap keys the
  pending link by program object.
- **How it reaches the line:** `omwGlPerfWindow` adds window deltas `programsNew`/`linkMs` and `linkMaxMs` to
  `window.__omwGlPerf`; `omwGlPerfTelemetry` appends ` programsNew=<n> linkMs=<x.x> linkMaxMs=<x.x>` on WebGL2,
  only when the window made a link (the WebGPU branch and its `pipelinesNew=`/`pipelineMs=` are untouched).
  `?glperf=0` turns it off with the rest.
- **Test:** a new glperf.test.ts case (fake context, injected clock): two links, 2+30 and 2+8 ms, a repeat query
  and another pname, then the window (programsNew=2, linkMs=42, linkMaxMs=32), the exact telemetry fields, and
  the next window empty with the max reset. Before the diff: fails (`programsNew` undefined). After: 13/13 pass.
- **Cost:** no OSG/deps rebuild, no wasm relink, no Lua change. `index.html` ships in the engine image, so it
  rides the next engine bake (or a statics-only image rebuild). Runtime: two `performance.now()` per link
  (~30 a session) and one pname compare per `getProgramParameter` call. Release-safe (no test hook).
- Limit: if the engine ever runs GL on a pthread (OffscreenCanvas proxy), the page wrap would see nothing; the
  same holds for draws=/progs= today, so the counters would go to zero together and be noticed.

## Measured, and the counter that says when (OT3-3688, 25 December 2026)

The counter above has been in the page for some time (`programsNew= linkMs= linkMaxMs=`). The only kept log with it is Firefox on
WebGL2 on the fast laptop, two first starts of the release candidate 98b03052 (each under a minute of play):

| when | programs | ms together | longest program |
|---|---|---|---|
| first step from the ship to the land, start 1 | 12 | 1,130 | 358 |
| the same, start 2 | 12 | 1,057 | 327 |
| on the ship, start 2 | 2 | 199 | 101 |

So one program can take over twice the 10 to 150 ms estimated above. Both large ones fall into the frame of the door (5.6 s; start 2: a load of 4.4 s).
Links before the first five-second window are in no line, and nothing says what happens in a longer walk.

New: `glWait=start:3/410/300,door:1/1130/1130,play:2/95/61` in the telemetry line (example numbers): frames that waited 10 ms or more for new shaders,
ms together, the longest frame; totals since the page was opened, so the last line before the tenth minute has the first ten. `start` is before any place was
loaded (what was built before the first frame counts as one), `door` the frame that loaded a place or a frame behind the page's loading screen, `play` the
rest. Waits for a compile count as well. A wait the browser puts off to the first draw is not seen. Page only; the cure waits for `play`.
`door` is an upper limit for "behind a loading screen": a border crossed on foot in one piece counts there too, and the player sees that stop. So a small
`play` alone does not say "no stops while walking"; look at the `[cell] load` lines of the same run.
