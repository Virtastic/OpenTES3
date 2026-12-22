# Both renderers: what the overhaul means for WebGL2 and WebGPU

Area: renderers. Tickets: OT3-1029 (WebGPU faster than WebGL2), OT3-245..258 (WG3-WG16), OT3-920,
OT3-960. Priority: **P1** (every overhaul item must land on both, through the shared GLSL and the
WG5 bake), **P2** (WebGPU-only wins: clustered lighting, compute, bundles).

## Current state

- **WebGL2 is the shipped renderer;** WebGPU is opt-in (`?renderer=webgpu`, the Settings row, the
  server's `[renderer]` policy) in an `OMW_WEBGPU=1` dual engine (+46 KB brotli). `docs/WEBGPU.md`
  has the full status table.
- **WebGPU records OSG's GL draws** and translates every scene shader from the same GLSL ES 3.00
  sources (WG5, `wasm-build/webgpu/wgsl-bake.mjs`, 105/105 sources), so any shader change in
  `openmw/files/shaders` or an omwfx file reaches WebGPU after a wgsl/out regeneration. Engine-side C++
  render changes need their WebGPU mirror in the bridge (`osg_wgpu_bridge.cpp`) when they issue GL the
  recorder does not see (OT3-963's distortion bin was such a case).
- **Speed:** s989 on wg-1d7e11cf (Arc A750, high, 1280x720): WebGPU frame p50 37-60 ms against WebGL2
  19-34 ms on the same views (Seyda Neen street 52.1 vs 26.0; Balmora street 58.4 vs 27.9; Vivec
  canton 58.1 vs 27.2). Rounds OT3-983..1029 since then (unbaked) expect ~1.1-1.15x WebGL2 at
  balmora-street, "not parity". Parity of pixels was fine: 12/12 pairs passed SSIM >= 0.8, worst
  0.904.
- **Browser reach** (web3dsurvey, 2026-12-01): `texture-compression-bc` 99.98% of Windows WebGPU,
  `timestamp-query` 98.9% (Chrome quantises to 100 us), `rgba16float` core; Firefox's WebGPU breaks
  with heaps over 2 GB (bug 2022805, see `perf-memory-gpu-budget.md`).

## Rules for the overhaul

1. **Shader-only items** (AA pass, tone curve, SSAO, sharpening, fog terms, soft shadows) are
   written once in GLSL ES 3.00, must pass `server/test/webgpu-wgsl.test.ts` (the host corpus expands,
   translates and validates) and the reserved-word guard (OT3-918), and need an engine rebake plus a
   wgsl/out regeneration before an `OMW_WEBGPU=1` bake.
2. **Engine render-path items** (cascades, MSAA, clustered lighting, the atlas, mip generation) need
   a WebGPU check: does the recorder see every GL call? The atlas and mip generation are upload-side
   (the texture path already handles DXT with and without mips); cascades are handled by WG9's
   per-view depth arrays; MSAA under post exists on WebGPU (WG10) and not on WebGL2.
3. **s989/s1280 with `HARNESS_RENDERER=both`** is the acceptance for any visual change.

## WebGPU-only opportunities (P2, after parity)

- **Clustered lighting** with the upstream compute shaders (`lighting-light-limits.md`
  Improvement 2): ends the per-object light cap and its uniform uploads.
- **Render bundles** for static paging chunks, once OSG state churn per draw is lower (OT3-983 judged
  "does not fit yet").
- **GPU timestamps** per pass for the telemetry (`timestamp-query`): the GPU-time number the WebGL2
  side mostly lacks.
- **Compute-based particle simulation** (weather, smoke) instead of osgParticle's CPU update and
  per-frame upload.

None of these should start before WebGPU is at least at WebGL2's frame time (OT3-1029), because the
renderer is opt-in and a WebGPU-only look would split what players see.

## How-to

This note has no improvement of its own beyond its rules. The how-to is the procedure every other
note's change follows to land on both renderers, then the WebGPU-only items in order.

### H1 (P1): the mirror procedure for a shader-only change

1. **Edit both trees.**
   - Scene shaders: `openmw/files/shaders/<path>` and its copy `fsroot/resources/shaders/<path>`
     (the copy the engine loads, `link-openmw.sh:341`).
   - omwfx: `openmw/files/data/shaders/` and `fsroot/resources/vfs/shaders/`.
   - `webgpu-wgsl.test.ts:478` fails when the copies differ by more than the "Modified by Virtastic"
     header. `wgsl-bake.mjs` reads the fsroot copies, because a bake from `openmw/files` missed
     every scene shader (2026-11-24).
2. **Register new defines.** A new `@define` gets an entry in `wasm-build/webgpu/permutations.mjs`
   (e.g. `terrainDefines` `:165`, the water programs `:230-231`, the TERRAIN/SKY texture-matrix maps
   `:318-321`). Without it, WebGPU logs `[gpu] wgsl miss` and draws nothing for that shader.
   A new omwfx technique needs no permutation entry (`omwfxSources`, `:461`). It does need its name
   added to the list at `webgpu-wgsl.test.ts:430`.
3. **Run the guards.**
   `ci/capped.sh 4 -- npx tsx --test test/omwfxreserved.test.ts test/webgpu-wgsl.test.ts test/webgfxsettings.test.ts`
   (from `server/`). This covers the ES 3.00 reserved words (OT3-918), the copy match, the coverage
   and the page's settings keys.
4. **Regenerate the WGSL.**
   `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`.
   - The bake exits 1 and lists every source that failed to translate, every mismatched program and
     every coverage gap. Fix those in the GLSL, not in the WGSL.
   - `wgsl/out` is gitignored. `link-openmw.sh:251-260` packs it into an `OMW_WEBGPU=1` bake only.
5. **Bake.** One `OMW_WEBGPU=1` engine carries both renderers (`Dockerfile:67`). Prod stays at 0,
   because `deploy/build-prod.sh` does not pass it. So WebGL2 is what ships, and WebGPU is checked
   on the same bake.
6. **Accept.**
   - `MEASURE_ON=1 HARNESS_RENDERER=webgpu SCENARIOS=s989` (`MEASURE_AB_QUERY` for the change's
     switch). Pass: parity SSIM of `MEASURE_PARITY_MIN_SSIM` (0.8) or more per view.
   - `HARNESS_RENDERER=both` s1280 (`DRAWUP_PLACES` and `DRAWUP_HOURS` for the change) and s992
     (`S992_PARITY_GATE=1`).
   - WebGPU fails on any `[gpu] error type=`, `not recorded`, `device lost` or `wgsl miss` line.

### H2 (P1): an engine render-path change

1. Check whether the WebGPU recorder sees each GL call the change adds.
   - The recording is in `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` (`record*`; for example the
     texture classes at `:600-615`, where `Texture2DArray` is already handled).
   - The pure logic is in `wasm-build/webgpu/scene_logic.cpp` and `wg_post.cpp`/`wg_shadows.cpp`,
     host-tested in `wasm-build/webgpu/test/*_test.cpp`. `server/test/webgpu-logic.test.ts`
     compiles and runs them.
2. A raw GL call outside OSG (`glBlitFramebuffer` in `transparentpass.cpp:163`,
   `luminancecalculator.cpp:21`) needs its mirror in the bridge, as OT3-963's distortion bin did.
   Add a host test for the rule.
3. Accept as in H1, plus the scenario of the subsystem: s1001 for water, s1013/s1012 for depth and
   soft particles, s1000 for the sky.

**Cost:** that of the change itself. **Needs:** an engine rebake.

### H3 (P2, only after OT3-1029 parity): WebGPU-only items, in this order

1. **GPU timestamps.**
   - `timestamp-query` is already in the feature table (`omw_webgpu.cpp:79`, optional).
   - Record a timestamp pair per pass (shadow, scene, post) in `wgpu_scene.cpp`, and resolve them
     into `wg_perf`'s `FramePerf`, with a host test in `wg_perf_test.cpp`.
   - Expose `window.__omwGpuMs`, and add `gpuMs=` to the page's `[telemetry]` line
     (`play/index.html:1032`).
   - Chrome quantises to 100 us, so report a 5 s mean.
   - This is the GPU number `post-antialiasing.md` H3 and the tier choice need.
2. **Clustered lighting.** Port upstream's compute light culling (`lighting-light-limits.md`
   Improvement 2) as a WGSL compute pass in the bridge, and remove the per-object `LightBuffer`
   uploads on WebGPU only. Accept on s1280 night (the light-cut findings) and s989 frame p50.
3. **Render bundles** for the static paging chunks, once the per-draw state churn is down (OT3-983).
4. **Compute particles** for weather and smoke: `recordParticles` in the bridge, s1000 for
   acceptance.

**Cost:** GPU-side wins, with zero download beyond the code (+KB). WebGPU stays opt-in, so none of
these may change the look on WebGPU alone. **Needs:** an `OMW_WEBGPU=1` bake. A prod rebake only
when WebGPU ships.
