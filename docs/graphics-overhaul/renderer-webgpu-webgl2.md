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
