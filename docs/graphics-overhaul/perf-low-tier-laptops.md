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
