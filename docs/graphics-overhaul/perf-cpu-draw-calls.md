# Performance: the frame is CPU-bound on the draw traversal

Area: performance. Tickets: OT3-983/1017/1020/1023/1025/1029 (WebGPU per-draw cost), OT3-211
(atlas), OT3-964 (alpha), OT3-212 (dynamic view distance). Priority: **P0** (measure draws per frame
on WebGL2 and ship the atlas, `meshes-alpha-atlas-drawcalls.md`), **P1** (a draw/state counter and
GPU timer on WebGL2), **P2** (culling and instancing).

## Current state and evidence

- **CPU-bound.** The engine's own frame time tracks the displayed frame time in every s989 view
  (wg-1d7e11cf, Arc A750, 1280x720, high, uncapped): WebGL2 frame p50 19-34 ms with engine p50
  within 0.5 ms of it (Seyda Neen street 26.0/25.9, shore 34.3/34.0, Balmora river 27.5/26.9, Vivec
  slope 18.9/18.5). The first profile (`docs/PERF-PROFILING.md`) put render traversals at 48% of the
  frame (draw 27, cull 12), actor mechanics 16, Lua 11, sound loading 11.
- **Live players** (the VPS's client telemetry, read-only, 24 h to 2026-12-01 ~04:00 UTC, 5 visible
  sessions, all `tier=high`): fps p50 60-204 (vsync-capped ones at 60), engine `frameMs` p50 4.5-12 ms,
  `worstFrameMs` p50 17-33 ms but p95 up to ~1000 ms in three sessions (hitches: loads, see
  `loading-boot-and-streaming.md`). GPUs seen in `[gl] renderer` lines: GTX 980 (D3D11), RTX 4080
  Laptop (GL), Apple M5 Max (Metal), Intel UHD 630 (D3D11). Small sample; read it as "good machines
  hold 60, the hitches are loading, not rendering".
- **Draws:** ~1300-1700 per frame in towns (the WebGPU recorder's count, same scene graph), ~1770
  drawables per the page's own note. Object paging merge factor 100-1000 does not move it (900-990).
- **WebGPU** is still 1.1-2x slower than WebGL2 on the same frames: s989 at wg-1d7e11cf had WebGPU
  p50 37-60 ms against WebGL2 19-34; OT3-1029's bench expects ~1.1-1.15x after round 6 (unbaked).
  The gap is wasm CPU in the recorder plus OSG's traversal; see `renderer-webgpu-webgl2.md`.
- **What the repo cannot measure yet:** draw calls and state changes on WebGL2 (no counter), GPU time
  per pass (no timer query; `EXT_disjoint_timer_query_webgl2` is on ~79% of Chrome and ~94% of Edge
  per web3dsurvey, and WebGPU's `timestamp-query` is quantised to 100 us in Chrome).

## Improvement 1 (P0): cut draws where the cost is (near field, towns)

In order of value per effort:
1. **The texture atlas** (built, off): `meshes-alpha-atlas-drawcalls.md`. Hours to measure.
2. **More alpha-test entries** for soft-alpha flora after a look check (same note).
3. **Torch and sconce particle systems** (3 systems, 9 draws per tiki torch, 1457 placed):
   `sky-weather-sunglare-particles.md` Improvement 3.
4. **Instanced statics** (kelp, menhirs, cave plants): same mesh note, Improvement 3.

## Improvement 2 (P1): count draws and time the GPU on WebGL2

A per-frame draw/state-change counter in the GL path (wrap the WebGL2 `drawElements`/
`drawArrays`/`useProgram`/`bindTexture` in the page's `getContext` wrapper, counted in JS, no
engine change) and `EXT_disjoint_timer_query_webgl2` around the scene, shadow, water and post passes
(engine side, where available), reported in the `[telemetry]` line as `draws=`, `progs=`, `gpuMs=`.
Then the dynamic view distance and the tier choice could use real GPU time instead of inferring it.
**Cost:** page counter: 1 day, no rebake. Timer queries: 2-3 days, engine rebake. **Risk:** the JS
wrapper adds a few ns per call (measure; it can be sampled 1 frame in 60). Telemetry is already
anonymous (no personal fields).

## Improvement 3 (P2): culling

- **Small feature culling** is at 3 px for the scene (`[Camera]`), 30 px for water reflections;
  try 4-6 px on low.
- **Occlusion culling:** towns (Balmora, Vivec cantons) hide most of the scene behind walls; OSG's
  occlusion queries are not usable on WebGL2 (no `SAMPLES_PASSED`; only boolean any-samples, async).
  A cell-level portal/PVS for interiors and a coarse CPU occluder (the canton walls) are research;
  2-4 weeks, uncertain gain. Measure first with the counter (how many draws are behind a wall).
- **Render bundles** (WebGPU) for static paging chunks: OT3-983 judged they "do not fit yet"
  because OSG re-records state per draw; revisit after round 6.

## Improvement 4 (P2): off the main thread

The WorkQueue runs inline under emscripten (`openmw/components/sceneutil/workqueue.cpp:54-104`:
real workers froze the tab on a main-thread futex wait against a worker holding the object cache or
the ICO; `OPENMW_WORKQUEUE_THREADED=1` opts back in), so cell preloads and NIF parses are frame
stalls. (`WASM_ADAPTATIONS.md` section 3 still says the WorkQueue runs worker threads: stale.) Real worker threads for NIF parse/collision build (CPU-only, already
thread-safe upstream) are the largest structural win; `WASM_ADAPTATIONS.md` section 3 has the
constraints. Weeks; separate from graphics but it decides the hitches.
