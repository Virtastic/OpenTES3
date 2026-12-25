# WebGPU pipeline prewarm and a compile-time counter (OT3-1649)

> **Rebuild (pass 328): obsolete, step 2.** Few pipelines, all known at the start.
>
> **Stale (pass 310):** the prewarm is no longer a plan. OT3-1789 (`38c892614`, async pipelines, <= 2 sync per frame) and OT3-1792 (`1cb6e8cc3`, localStorage loading-screen prewarm) implement sections 3-4 for hotfix 15. Per-cell prewarm (section 5) is still open. Proof: `hotfix15-webgpu-proof.md`.

Ticket: OT3-1649 (split from OT3-1074, the WebGL2 telemetry ticket, on 2026-12-04). The counter is applied
(`fefecc928`, subject tagged OT3-1074 by mistake; Awaiting Bake/Sweep on OT3-1649); the prewarm is a plan only.

OT3-1065 note (pass 176). Notes only: nothing here is applied to the repo. Read at `50833371f`.
The trigger is pass 174 (`live-telemetry-2026-12-04.md`). Some live WebGPU windows have one
`worstFrameMs` of 2-45 s and are normal before and after. Neither rank 1 (CPU) nor rank 2 (iGPU cap)
addresses that. The likely causes are first-use pipeline or shader compile, or a device hang.

## What we have now

**Every scene pipeline is created lazily, synchronously, on the first draw that needs it.**
- `wgpu_scene.cpp` `pipelineFor()` (~2500-2602) encodes the `PipelineKey`, then checks the
  last-key memo and the hash map. On a miss it builds the descriptor and calls
  **`wgpuDeviceCreateRenderPipeline`** (the sync API) in the middle of recording the frame.
  Pipelines are never released.
- A compute pipeline (`~5000-5015`) is created the same way, on its first dispatch.
- Shader modules: `moduleFor()` (~1380-1400) reads the `.wgsl` file and calls
  `wgpuDeviceCreateShaderModule` the first time a program asks for that path.
- `wg_post.cpp` (depth resolve, post passes) and `wg_gui.cpp` (MyGUI) also create pipelines
  synchronously, once each.
- **`createRenderPipelineAsync` is not used anywhere.** The bridge already runs async callbacks
  without ASYNCIFY/JSPI (`WGPUCallbackMode_AllowSpontaneous`, `omw_webgpu.cpp:28`, used for the
  device-lost callback and occlusion `mapAsync`). So the async API needs no new build mode.
- **Counters that exist:** `PipelineStats` (`scene_logic.hpp:844`) counts creations, and counts again
  after warm-up. Warm-up is `omw_wgpu_mark_warm()` from the harness, or 600 frames in a row with no
  creation. Those counts go to the console as `[gpu] warm: N pipelines before warm-up` and
  `[gpu] pipelines created after warm-up: ...`. `FramePerf::pipelinesCreated` reaches
  `__omwWgpuPerf.pipelines`, but only as a **per-frame mean**: 40 pipelines in one 45 s frame,
  averaged over a 5 s window, shows as a fraction. **None of this reaches the `[telemetry]` line**,
  which on WebGPU carries only `draws= gpuMs=-` (`omwGlPerfTelemetry`).

## How many pipelines a cell needs

- The baked shader set: `permutations.mjs` expands the engine's define maps. The bake reached 68
  programs, then 99, then 189 (docs/WEBGPU.md:30/1510/1981). `wgsl/captured-keys.txt` adds 15
  captured keys.
- A pipeline is a program combined with its `PipelineState` (blend, depth, cull, bias, A2C), its
  vertex layout, its targets and its sample count. So several pipelines exist per program.
- What harness logs show (`~/opentes3-work/*/*.log`, every `[gpu] warm:` and after-warm-up line):
  - **13-70 pipelines before warm-up.** The usual figure is 51 (12 runs), and 14 appears 4 times.
  - **Up to 87 in total**, with 1-12 more created after warm-up as the player walks into new
    content.
  - **At most 45 in a single frame.**
- Each new cell type (interior, exterior, water, first actor, first spell effect) brings its own
  burst. A burst of 30-45 creations in one frame fits the single-long-window pattern. Metal and
  D3D/FXC (Windows) compile slowly, about 50-500 ms per pipeline on weak iGPUs, so a burst like that
  matches 2-45 s.

## The counter (written: `~/opentes3-work/gfx-diffs-combined/webgpu-pipeline-telemetry.diff`)

5 files, +66/-1, sha256 `f2866756f8fe`. It applies (`git apply --check`) to `50833371f`, and it is
independent of the rank stack.

- `wg_perf.hpp`: adds `FramePerf::pipelineMs` and a running total for it in `PerfWindow`. Adds
  `sum()`/`sumMs()`, which give **window totals**, not means.
- `wgpu_scene.cpp`: wraps the three create calls (render pipeline, compute pipeline, shader module)
  in `emscripten_get_now()`. A compute creation now also counts in `pipelinesCreated`. It publishes
  `__omwWgpuPerf.pipelinesNew` / `.pipelineMs` (the window sums).
- `play/index.html` `omwGlPerfTelemetry`: on WebGPU, adds `pipelinesNew=<n> pipelineMs=<ms>` when
  the engine publishes them. An older engine sends the same line as today.
- Tests:
  - `server/test/glperf.test.ts`: two new tests, both of which **fail before** the diff (checked:
    10 pass / 2 fail without the source change, 12/12 with it). The first checks the line format.
    The second is static: each `wgpuDeviceCreate{RenderPipeline,ComputePipeline,ShaderModule}` in
    `wgpu_scene.cpp` is timed on the next line, and the sums are published.
  - `wasm-build/webgpu/test/wg_perf_test.cpp`: `pipelineTotals()`, 31885 checks / 0 failed on the host.
- **Reading it:**
  - `pipelinesNew` > 0 in the window with the huge `worstFrameMs` means compile on first use.
  - `pipelinesNew=0` in that window points to a device hang/TDR, or to streaming (check
    `sfsStallMs`).
  - `pipelineMs` is only the time **in the JS-side call**. Chrome/Dawn returns a pipeline object
    early and compiles on the GPU process, so the stall can land at the next submit or present
    instead. Treat `pipelinesNew` as the key signal and `pipelineMs` as the direct cost where a
    browser compiles in the call.
  - `__omwWgpuPerf` is the engine's own 5 s window and is not aligned with the page's 5 s send. A
    burst can appear on two lines, or one line late. Compare neighbouring lines.
- Needs an engine rebake (C++) to report anything. It adds no cost to a frame that creates nothing.

## The prewarm (plan, not written)

1. **Record the keys.** Write each new `PipelineKey` (its encoded bytes, plus the module paths) to a
   list, as a first step behind `?wgkeys=1`. It can also be saved per (renderer, adapter class) in
   IndexedDB.
2. **Ship a common set.** A harness walk (s992 balmora-port plus an interior, water and combat)
   dumps the union. It is baked as `wgsl/pipeline-keys.bin` next to the WGSL, so its keys match its
   modules. Expected size: under 100 keys, a few KB.
3. **Prewarm during the loading screen.** After device creation and before the first scene frame,
   call **`wgpuDeviceCreateRenderPipelineAsync`** (AllowSpontaneous) for every key in the set, at
   most about 8 in flight. Each callback stores its pipeline in `pipelines[h]` under the same key
   bytes, so `pipelineFor` finds it. A draw whose key is still pending falls back to the sync create,
   so it never waits on a promise. The loading screen waits for the prewarm with a cap of about 5 s,
   then goes on, and the rest finishes in the background.
4. **The tail, after the load.** A key that is new in play: queue it for async creation and **skip
   that draw for one or two frames** (a missing object for one frame against a 2 s freeze). This
   step is a look call for the maintainer. The safe default keeps the sync create and only prewarms.
5. **Per cell.** On a cell change the loader already knows the cell. Prewarm the keys recorded for
   that cell type, or for the whole session's set, during the cell's loading screen.

**Cost.**
- Steps 1-3: about 1-2 days. Most of it goes into making the key set portable. Keys carry formats
  and sample counts, which depend on the tier (MSAA) and the canvas format (bgra8 on Apple), so
  either filter the set at runtime by matching the current targets, or store it per tier.
- Load time: +0.5-3 s on a slow iGPU, but that time is taken off the first minutes of play.
- Memory: under 1 MB of driver objects for about 100 pipelines.

**Risks.**
- A stale key set after a WGSL change wastes compile work, but stays correct, because only exact
  key matches are used. Stamp the set with the WGSL bake hash.
- Async creation errors arrive in the callback, not as an uncaptured error. Count them in `gpuErr`,
  but never trip OT3-1498's fatal check during the prewarm: an invalid prewarm pipeline is never
  used.
- Firefox/Safari behave differently with async creation. Safari may still serialize it, but the
  wait moves to the loading screen either way.
- Multiplayer: none (client-local).
- Look: none in steps 1-3. Step 4 drops a draw for a frame and needs a look call.

**Static test for the prewarm:**
- `wgpu_scene.cpp` contains `wgpuDeviceCreateRenderPipelineAsync`, and its callback stores into the
  same `pipelines` map.
- The key set file parses, and every key's module paths exist in the bake.
- The `PipelineKey` encode/decode round-trips (host test in `scene_logic_test.cpp`).

## Priority and order

- **P1, counter first.** The counter is small and ready. It goes in the next engine bake, so one
  round of live data shows whether the 2-45 s windows are compile (pipelinesNew > 0) or hangs.
- **The prewarm (P1/P2) waits for that data.** If the stall windows show `pipelinesNew` of 0, the
  fix is the rank 2 watchdog or the cap, not a prewarm.
