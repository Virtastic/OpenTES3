# Low-tier and laptop players: the tier ignores the GPU, and nothing scales resolution

Area: performance (tiers). Tickets: OT3-642 (memory tiers), OT3-212/978 (dynamic view distance),
OT3-1074 (WebGL2 draw/GPU telemetry). Priority: **P1** (put the GPU and the render size in the
telemetry line, so the question can be answered from real players), **P2** (a GPU-aware tier and
dynamic resolution), **P3** (a "very low" tier).

## Current state

- **The tier is chosen from memory only** (`play/index.html` ~2960-2993): `navigator.deviceMemory`
  >= 8 is high, <= 4 is low, unknown memory with 8+ cores is high, else mid. The GPU is never
  considered. A laptop with 16 GB and an Intel UHD 630 gets **high**: an 8192 x 8192 32-bit shadow
  map (256 MB of shared memory), a 16384-unit view distance with `min size 0.005` paging, object
  shadows, 1024 water RTTs.
- **Live GPUs** (read-only VPS logs, `[gl] renderer:` lines since the 2026-12-01 container start):
  RTX 4080 Laptop, RTX 3060 Ti, GTX 980, Apple M4 (two sessions), Apple M5 Max, **Intel UHD Graphics
  630 (two sessions)**, and two Brave sessions that mask the renderer. Every telemetry line of the
  last 24 h reads `tier=high` (first agent's count). So integrated GPUs are already playing on the
  high tier.
- **Render size:** device pixels (CSS size x `devicePixelRatio`), capped at **4 MP**
  (`window.__maxPixels`, `play/index.html` ~2049-2060), times the optional SSAA factor. A MacBook Air
  (1470x956 CSS at DPR 2) renders about 4 MP; a 1080p laptop at 125% scaling renders 2 MP. Nothing
  lowers it when the GPU cannot keep up.
- **The dynamic view distance** (`viewdistctl.lua`, OT3-978) steps the view distance down when the
  frame is over 22 ms. That relieves the CPU (fewer chunks and draws) but barely the GPU: the
  pixels shaded per frame are the same at 8192 or 16384 units. A fill-bound iGPU at 4 MP sees the
  controller walk to its floor and the frame stay slow.
- **The telemetry cannot tell CPU-bound from GPU-bound.** It has `fps` and the engine's
  `frameMs` (CPU), `tier`, `heapMb`, but no GPU name, no render size, no SSAA factor, no draw count
  and no GPU time. The `[gl]` line is logged under a different session key from the telemetry
  lines, so the two cannot be joined after the fact (the join failed on the live logs 2026-12-01).

## Improvement 1 (P1): make the telemetry answer "CPU or GPU?"

Add to the `[telemetry]` line: `gpu=<vendor/family token>` (from `WEBGL_debug_renderer_info` or
WebGPU's `adapterInfo`, reduced to a short closed set such as `intel-uhd`, `intel-iris`,
`intel-arc`, `apple-m`, `nv`, `amd`, `other`, so no fingerprinting detail is shipped),
`px=<render width>x<height>`, `ss=<factor>`, and OT3-1074's `draws=` and `gpuMs=` where available.
With `fps` far below `1000/frameMs` the frame is GPU- or browser-bound; with them equal it is CPU.
Page only, a day, no rebake; it belongs with OT3-1074.

## Improvement 2 (P2): a GPU-aware tier

Keep the memory rule as a ceiling and add a GPU floor: an integrated GPU (`intel-uhd`,
`intel-iris`, older `amd` APU names, `mali`, `adreno`) caps at **mid** for the shadow map
(4096: 64 MB instead of 256 MB of shared memory) and RTT size, keeps the view distance the memory
tier allows (the CPU decides that one), and starts at a lower render size (below). Apple M-series
and Arc/discrete keep the memory tier. **Cost:** a day plus a review of the token list. **Risk:**
a wrong token gives a strong GPU a lower shadow map (not a failure, and `?tier=` still overrides).

## Improvement 3 (P2): dynamic resolution

A render scale between 0.6 and 1.0 of the current size, stepped like the view-distance controller
but driven by the GPU signal (Improvement 1: frame time well above the engine's CPU time, or
`gpuMs` where the timer exists). The page already owns the canvas size; the engine's
`[Video] resolution` and the post targets follow a resize today (it is how SSAA works), so the
first version can be page-side, applied at a pause (a loading screen or a door) to avoid the
"resize war" the page comment describes. With the post-process AA pass (`post-antialiasing.md`) a
0.75 scale on a 4 MP display is hard to tell from native.
**Cost:** 3-5 days (the controller, applying it without the FBO churn, s989 on a forced low scale).
**Risk:** resizing mid-play re-creates targets: apply only at safe points; the HUD is MyGUI at the
same canvas size, so text would scale too unless the HUD stays at native (check). Multiplayer none.
**Needs:** page change; an engine rebake only if the resize must happen inside the engine.

## Improvement 4 (P3): a "very low" tier

Shadows off, per-vertex lighting (`force per pixel lighting = false`), 6144 view distance, water
shader off. Only if the telemetry shows sessions on iGPUs below 30 fps after Improvements 2-3.

## What each overhaul item costs a laptop (GPU side)

| item | iGPU effect |
|---|---|
| AA pass (SMAA/FXAA) | +0.3-1 ms at 1080p; worth it, and it makes a 0.75 render scale acceptable |
| two cascades instead of one 8192 map | -128 MB shared memory on high; one more shadow pass of CPU |
| single-pass terrain | the biggest fill saving on outdoor frames (3-4 shading passes to 1) |
| dither for the night posterization | free |
| float scene target | +8 MB and bandwidth; keep RGBA8 + dither on iGPUs |
| GPU skinning | moves work to the GPU; a net win on CPU-bound frames, neutral on iGPUs |

## How-to

Correction (2026-12-01, found writing this): the engine already has a scene-only render scale,
`[Video] internal render scale` (0.2-1.0; the post-processor renders the scene FBO chain at that
fraction and upscales, the canvas and the MyGUI HUD stay native: `engine.cpp:719-735`,
`renderingmanager.cpp:1405-1411`), set at boot by `?rs=F` (`play/index.html` ~3018), by the Options
resolution list, and live by the release export `omw_set_render_scale(s)` (`engine.cpp:1357`, not
a test hook). "Nothing scales resolution" means only that nothing lowers it on its own. The HUD
worry in Improvement 3 does not apply.

All four are page changes (`play/index.html`): no engine rebake, no peer rebuild.

### 1. Telemetry that says CPU or GPU (P1)

1. A `/*GPUCLASS*/ ... /*END GPUCLASS*/` block with `omwGpuClass(renderer)` mapping the renderer
   string to a closed token set: `intel-uhd` (`/UHD|HD Graphics/`), `intel-iris` (`/Iris/`),
   `intel-arc` (`/Arc/`), `apple-m` (`/Apple M\d/`), `nv`, `amd-apu` (`/Radeon\(TM\) Graphics|Vega \d+ Graphics/`),
   `amd`, `mali`, `adreno`, `sw` (the `omwGlCheck` software regex), `masked` (Brave's generic
   string), `other`. Input: the renderer `omwGlCheck` already read on a throwaway canvas
   (`omwGl.renderer`, ~1503), or WebGPU's `adapterInfo` when that renderer runs.
2. Telemetry line (~1032, after `tier=`): `gpu=<token> px=<__renderW>x<__renderH>
   rs=<internal render scale> ss=<SSAA factor>`, and OT3-1074's `draws=` / `gpuMs=` where they exist
   (`gpuMs` only with `EXT_disjoint_timer_query_webgl2`, often absent). Keep the raw renderer
   string out of telemetry (fingerprinting); `[gl] renderer:` stays the one debug line.
3. Server side: the telemetry parser (`server/src/net/http.ts:469`, OT3-642, reads `tier=` and
   `heapMb=`) labels by `gpu=` too if the metrics want it; extend its test.
4. s470 launches with no page query (`launchClient('lowend', '', BOOT)`, :53): add a
   `MEASURE_QUERY` knob (as s989's `MEASURE_AB_QUERY`) so the steps below can force switches.
5. Tests: `server/test/gputier.test.ts` (new) lifts the block the way `renderer-select.test.ts`
   lifts `/*RENDERER*/` and checks the live strings: "Intel(R) UHD Graphics 630" -> `intel-uhd`,
   "ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)" -> `intel-arc`,
   "Apple M4" -> `apple-m`, RTX 4080 Laptop / 3060 Ti / GTX 980 -> `nv`, SwiftShader -> `sw`.
   `ci/capped.sh 4 -- npx tsx --test test/gputier.test.ts test/chattiers.test.ts`.
6. Harness: any run's client log (s470, `MEASURE_ON=1 MEASURE_THROTTLE=4 SCENARIOS="s470"`):
   the telemetry line carries `gpu=intel-arc px=` on the laptop.
- **Pass:** after the next deploy, one day of live logs answers, per token, fps against
  `1000/frameMs`. **Cost:** none (a regex at boot, ~40 bytes a line).

### 2. A GPU-aware tier (P2)

1. In the tier choice (~2974-2975): after `__tier` is picked, if `!/[?&]tier=/.test(location.search)`
   and `omwGpuClass(omwGl.renderer)` is `intel-uhd`, `intel-iris`, `amd-apu`, `mali` or `adreno`,
   take `shadowRes` and `rtt` from `mid` (keep `vd`, `minSize`, `lru`, `actors` from the memory
   tier: the CPU decides those) and start the render scale at 0.75 (below). Log it on the `[tier]`
   line (`gpuCap=intel-uhd`) and add `gpucap=1` to telemetry.
2. `?gpucap=0` (QA) turns the cap off for A/B.
3. Tests: `webgfxsettings.test.ts` runs the settings block per tier; add a case with a faked
   `omwGl.renderer` of each iGPU token: `shadow map resolution = 4096`, `rtt size = 1024`, view
   distance unchanged; `?tier=high` and `?gpucap=0` restore 8192.
4. Harness: the box's Arc is not an iGPU, so add `?gpucap=1` (QA) that forces the cap on any GPU.
   s989 `MEASURE_AB_QUERY=gpucap=1` against a plain run (GPU memory column ~190 MB lower: 256 ->
   64 MB shadow map; frame p50); s470 `MEASURE_THROTTLE=4 MEASURE_QUERY=gpucap=1` (fps on a
   throttled CPU); s993 with a `high-gpucap` variant (the 4096 map does not swim more).
- **Cost:** iGPU on high: -192 MB shared memory, shadows half as sharp (still mid's). Others: none.

### 3. Dynamic resolution (P2)

1. A `/*DYNRES*/` block: `omwDynResStep(state, sample) -> scale` (pure): sample every 1 s =
   displayed frame interval p50 (rAF deltas, as the telemetry's `fps`) and the engine's
   `__frameMs`. GPU-bound when interval > 22 ms and interval > 1.4 x frameMs for 3 samples in a
   row: scale -= 0.1 (floor 0.6). Headroom when interval < 18 ms for 10 samples: scale += 0.05
   (ceiling 1.0). Never step within 5 s of the last step; the view-distance controller
   (`viewdistctl.lua`, CPU side) is left alone: when frameMs ~ interval the frame is CPU-bound and
   only it acts.
2. Apply with `Module._omw_set_render_scale(scale)` (it calls `PostProcessor::resize`, rebuilding
   the scene FBO chain: a one-frame hitch). First version applies only at a safe point: the
   loading screen / a cell change (the page's existing loading hooks) or while the menu is open.
3. Respect the player: if the Options resolution list was used (a saved `internal render scale`
   < 1 in the user settings), the controller stays off. `?dynres=0` (QA) off, `?dynres=1` on; ship
   on for the iGPU tokens of Improvement 2 only, until the telemetry shows it helps.
4. Telemetry: `rs=` (Improvement 1) plus `rsSteps=` per window.
5. Tests: `server/test/dynres.test.ts` (new) lifts `/*DYNRES*/`: a GPU-bound trace steps down to
   0.6 and no lower; a CPU-bound trace (interval ~ frameMs) never steps; flapping traces respect
   the 5 s hold; recovery climbs to 1.0.
6. Harness: s989 `MEASURE_AB_QUERY=rs=0.75` (WebGL2 and WebGPU: the scale must reach the WebGPU
   post targets too, OT3-252; parity is judged against itself at 0.75, frame p50 and GPU busy
   against 1.0); s470 `MEASURE_THROTTLE=4 MEASURE_QUERY=dynres=1` (the controller's steps in the log, fps up);
   s1280 `DRAWUP_PLACES=balmora-street` with `dynres=1` (no resize mid-sequence: a `jump`
   finding on a whole frame means it applied outside a safe point).
- **Cost:** iGPU at 4 MP: fill cost x0.56 at 0.75 (the biggest single lever for a fill-bound
  laptop); text stays sharp; a 30-100 ms hitch per step at safe points. No memory or download cost
  (smaller targets). Page only; WebGPU must be checked (s989) before it is on there.

### 4. A "very low" tier (P3)

Only if the telemetry shows iGPU sessions under 30 fps after 2-3: `TIER.verylow = { vd: '6144',
minSize: '0.03', shadowRes: '1024', shadowDist: '512', rtt: '256', actors: '3072', lru: 48,
objShadow: false }` plus, written only for verylow, `enable shadows = false`, `force per pixel
lighting = false`, `[Water] shader = false`, render scale 0.6. `?tier=verylow`; extend the tier
regexes in the page, s742 and s1280. Test: `webgfxsettings.test.ts`, s470
`MEASURE_QUERY=tier=verylow`, s742 `MEASURE_TIER=verylow`.
Cost: looks clearly worse; page only.
