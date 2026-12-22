# WebGPU against WebGL2, measured in a real browser: what it means for the overhaul

Area: renderer choice and test method for every realism item. Priority: **P2** (WP2 blocks any shader-define change
on WebGPU; the rest is planning). WP4's frame split added in pass 17 (from `wg10-*`). Read 2026-12-01 (twelfth standing agent, pass 15) from the coordinator's
comparison run on `0b1ef2a7` (engine image `morrowind:webgpu-h0b1ef2a7`, which carries OT3-1029 rounds 8-9):
`~/opentes3-work/logs/wgcmp-0b1ef2a7.out` and the `-webgl2.log` / `-webgpu.log` lane logs, and the frames and key
captures in `.claude/worktrees/sweep-0b1ef2a7/wasm-build/harness-out/{webgpu-sky,webgpu-water,webgpu-walk}`. Chrome
on the Arc A750 (WebGL2 through ANGLE, WebGPU adapter `intel/gen-12hp`), 1280 x 720, view distance pinned at 16384.
**Correction (pass 16):** this run IS on release 3c's engine work: `0b1ef2a7` is live release 3c's `7328aee8` plus
scenario-only commits, and its image includes OT3-1162's OSG atomics rebuild. So the 1.10x below is the current
engine's number, not a pre-atomics one. One lane (`1 lane(s)` in the log). Related:
OT3-1029 (parity), OT3-1121, OT3-1159, OT3-1160 (WebGPU-only items), OT3-1148 (particle occlusion), OT3-1133 and
OT3-1140 (the normals target), `snow-ice-solstheim.md`, `foliage-backlit-leaves-canopy-normals.md`,
`vegetation-wind-sway.md` (new defines).

## What the run says

- **Speed: WebGPU is about 1.1x WebGL2's frame time everywhere.** Frame p50 WebGPU / WebGL2: s1000 sky and weather
  median 1.105 over 15 pairs (worst 1.234, dawn-street), s1001 water 1.114 over 6 (worst 1.189, shore), s992 walk
  1.096 over 8 (seyda-street 1.017 to balmora-port 1.185). Interiors pay the same share (Caius's house 7.21 / 8.29 ms,
  1.15; the shipwreck cabin 4.85 / 5.29, 1.09), so the gap is per draw on the CPU, not fill. OT3-1029's target is
  0.9 or less; docs/WEBGPU.md round 9 expected balmora-street at 0.90-0.93x, and this run has it at **1.10x**
  (36.13 / 39.80 ms). The osg-bench gains did not reach the game frame on this image.
- **Images match on still views.** SSIM 0.976-0.998 on every view without moving content (dawn, noon, night, the
  bay, the shore, the cabin, all eight s992 views). The low pairs are all animated content captured at different
  instants: rain streaks and the rain ripples on the Seyda Neen path (thunder-street 0.836, rain-street 0.865), the
  water ripple simulation (ripples 0.800, dock 0.861; WebGPU runs it as a compute pass), and chargen's deck (0.825).
  The diff images (`diff-thunder-street.png`, `diff-ripples.png`) show nothing but streaks and ripple rings.
- **Weather particle permutations.** Both renderers drew the ash and the rain ("WebGPU particles ok, objects misses
  0"); what fails is the build-time corpus (WG5) that pre-bakes the WGSL modules. The captured ash key is
  `particle=1, simpleLighting=1, softParticles=1, alphaFunc=519` **without `disableNormals`**; the corpus infers
  `disableNormals=1` for every alpha-blended soft material (`materialDefines`, `permutations.mjs`: "mSupportsNormalsRT:
  post processing on"), but in this run the normals target was off on both renderers (`shadervisitor.cpp:787` adds the define
  only when the scene manager supports it). So the inferred key is wrong by one define, for ash and for every other
  NIF weather effect and soft particle. The rain key (`softParticles=0`) is in the corpus; WebGL2 recorded no rain key
  at all during the rain (the capture's timing in s1000, not a renderer fault).

## What follows for the overhaul

- **WP1, build and budget every realism item on WebGL2.** It is the default renderer and 10% faster today; the cost
  per tier in every note is WebGL2's. WebGPU-only items (clustered lights OT3-1121, render bundles OT3-1159, compute
  particles OT3-1160) wait for OT3-1029's 0.9x, as their tickets say. Nothing in the realism track needs WebGPU.
- **WP2, every new define needs both corpus variants.** The overhaul adds or flips shader defines: OT3-1148 turns
  `particleOcclusion` on (4 weather entries), OT3-1133 / OT3-1140 would turn the normals target on (every
  alpha-blended soft key gains `disableNormals=1`), and the notes add `@webSnow`, the foliage two-sided flag and the
  sway weight. Each changes the module key, so a WebGPU player gets a runtime compile (a hitch) or a miss for every
  key the corpus does not hold. The corpus must follow the page's settings per tier, not one assumption.
- **WP3, the parity scenarios are the overhaul's cross-renderer check.** s992 (8 still views, both renderers) is
  cheap and already reports SSIM and the frame ratio; any realism change that touches shaders runs it on both, with
  SSIM 0.97 or more on still views as the bar. Weather and water pairs need their moving parts held still to be
  compared at all.
- **WP4, measure before moving any item to WebGPU.** The 0.2 gap between round 9's expectation and this run says the
  game frame is not the bench's per-draw cost alone, and the atomics rebuild does not close it (this run already has
  it). Before any note assumes WebGPU headroom, the gap needs a per-phase split of the WebGPU frame (cull, record,
  submit, wait) on the game's own scene, not another rerun of the same pair; re-run the pair only after a round that
  targets what that split finds. The split is taken: see the next section.

## WP4 measured: where WebGPU's extra time goes (pass 17)

Read from the coordinator's profiled reruns on the same image (`morrowind:webgpu-h0b1ef2a7`):
`~/opentes3-work/logs/wg10-{1,2,3}.out` (s1000 noon-east-up and noon-street, s1001 bay, shore and cabin; each view
WebGL2 then WebGPU, one lane). wg10-1's "main thread per frame" is wrong by the frame count (770-984 "frames" for a
4.1 s window: 5.38 ms x 770 is the 37 ms x 112 of wg10-2), so only wg10-2 and wg10-3 are used. The profiled windows
run about 8% slower than the unprofiled ones; the engine's own timers ("unprofiled engine phases") agree with the
split below.

| view | frame p50 GL2 / WG (ms) | cull p50 GL2 / WG | draw p50 GL2 / WG | rest (mean) GL2 / WG | GPU process busy GL2 / WG |
|---|---|---|---|---|---|
| noon-east-up | 34.22 / 38.02 (+3.8) | 8.79 / 8.94 | 14.30 / 17.52 (**+3.2**) | 11.60 / 12.46 (+0.9) | 19.7 / 11.0 |
| noon-street | 29.59 / 30.98 (+1.4) | 7.98 / 7.34 | 12.25 / 13.87 (**+1.6**) | 9.86 / 10.55 (+0.7) | 17.0 / 9.3 |
| bay | 27.93 / 30.50 (+2.6) | 6.65 / 7.22 | 10.98 / 12.52 (**+1.5**) | 10.94 / 11.40 (+0.5) | 16.2 / 8.2 |
| shore | 36.05 / 39.04 (+3.0) | 9.23 / 8.95 | 16.26 / 17.42 (**+1.2**) | 11.22 / 13.65 (+2.4) | 21.4 / 10.0 |
| cabin | 5.40 / 6.20 (+0.8) | 0.98 / 1.02 | 1.53 / 2.04 (**+0.5**) | 3.15 / 3.36 (+0.2) | 6.5 / 2.8 |

- **The frame is main-thread bound on both renderers** (the renderer main thread is busy for the whole frame; the
  GPU process for half of it). Cull is renderer-independent and equal. **The draw phase carries most of the gap**
  (+0.5 to +3.2 ms: 40% of the gap at the shore, 84% on noon-east-up, all of it on noon-street where cull came out
  lower); the rest is the engine's other phases (+0.2 to +2.4 ms; the profile shows 0.3-0.6 ms of `webgpu-api` calls
  and about 0.3 ms more js-other in the engine phase).
- **Inside the draw (noon-east-up, profiled):** WebGL2 spends 10.1 ms in wasm and 5.5 ms in JavaScript and the GL
  API (webgl-api 3.44, js-interop 1.32, js-gl 0.74). WebGPU saves most of that JavaScript (webgpu-api 1.19, js-other
  1.4: about 2.6 ms) but spends **5.9 ms more in wasm** (16.02). By function: WebGL2's `RenderLeaf / State` is 14.91
  ms; WebGPU's is still **9.8 ms** (OSG's state apply runs, to record what the scene layer then translates) **plus
  `Scene::draw` 7.69** and 1.57 other. So WebGPU pays OSG's state tracking twice over: about two thirds of it as on
  WebGL2, then the translation into bind groups and draws.
- **What it means for the overhaul.** The GPU is not the limit on either renderer at these views (the GPU process is
  idle about half the frame on WebGL2, three quarters on WebGPU), so per-pixel realism items (foliage V1, the fog, the tone
  curve, SSAO at low resolution) do not compete with the draw-call cost; their budget is GPU time, which this rig has.
  Items that add draws or state changes (more lights per object, extra passes that re-draw the scene, a second
  material set) cost 1.1-1.3x the CPU on WebGPU (the draw p50 ratios above) until the recording cost falls. WP1 stands.
- **Not this note's job:** WebGPU round 11 (a cache that keeps last frame's draws, so an unchanged leaf skips both the
  OSG apply and the translation) targets exactly the +5.9 ms of wasm above; this note only records the split as its
  baseline. After round 11, the same five views and the same columns are the before/after.

## How-to

Files: `wasm-build/webgpu/permutations.mjs` (`materialDefines`, `OBJECT_MATERIALS`, `permutations()`),
`wasm-build/webgpu/wgsl/captured-keys.txt`, `wasm-build/mp-scenarios/s1000-webgpu-sky-weather.mjs`,
`s1001-webgpu-water.mjs`, `s992-webgpu-walk.mjs`, `play/index.html` (the `[Post Processing]` / `[Shaders]` blocks
per tier), `openmw/components/shader/shadervisitor.cpp` (780-800).

1. **WP2, normals target as an input:** give `materialDefines` a `normalsRT` option (default false, the page's state
   today) and set `disableNormals = '1'` only when `alphaBlend && soft && normalsRT`; have `permutations()` emit
   both values for every alpha-blended soft material as long as any tier can turn the normals target on. Then
   `node wasm-build/webgpu/permutations.mjs --add-capture` with the two `webgpu-keys-ash.json` captures, and check the
   s1000 ash line reads "0 not in the WG5 corpus" on both renderers.
2. **WP2, the overhaul's own defines:** for each new define a note adds (`particleOcclusion=1` with OT3-1148,
   `webSnow`, the foliage and sway flags), add it to the matching `OBJECT_MATERIALS` / weather entries in the same
   commit as the shader change, and add a line to the item's test: "s1000 / s992 on WebGPU report 0 keys not in the
   corpus".
3. **WP3, hold moving content still for the pairs:** in s1000 and s1001, before each paired shot of a rain,
   thunder or ripples view, set the game's time scale to 0 for the frame (or fix the ripple and rain seeds through a
   test hook) so both renderers capture the same instant; until then, mask those pairs out of the SSIM verdict and
   keep them as by-eye shots.
4. **WP4, re-measure after round 11:** the split is taken (the section above, wg10-2 and wg10-3). After the round that
   keeps last frame's draws, rerun s1000 and s1001 WebGL2 then WebGPU, `HARNESS_LANES=1` on an idle machine, with the
   profiler on; compare the draw p50, `RenderLeaf / State` and `Scene::draw` columns of the five views above and
   fold the ratios into this note and docs/WEBGPU.md's status table. Fix the profiler's frame count first (wg10-1's
   per-frame figure divides by 7x too many frames).
5. **Test:** the ash and rain lines read "0 not in the WG5 corpus" on both renderers; s992's 8 pairs at SSIM 0.97 or
   more; the moving pairs, once held still, at 0.97 or more too.

**Cost per tier:** none at run time (WP2 adds modules to the build-time corpus: a few more WGSL modules in
`openmw.data`, a few KB each; WP3 and WP4 are test time). Download: a few KB. Licences: none. **Needs:** WP2 an
engine rebake (the corpus is baked); WP3 scenario edits only; WP4 a run on round 11's images (the split is done).
