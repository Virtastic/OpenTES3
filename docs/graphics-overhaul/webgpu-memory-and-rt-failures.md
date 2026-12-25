# WebGPU memory, tab kills and render-target failures (pass 309, OT3-1065, notes only)

Head `97c88dbf4` (after OT3-1790, `1548fcf72`). Covers the readiness audit's lower-priority items
(`webgpu-readiness-audit.md` section 3 and rank 6): WGSL download, GPU memory for render targets now that the
device may ask for 16384 px textures, the wasm heap, render-target creation failures on weak devices, and the
four "out of wasm memory" browsers seen live. Nothing here was run; costs are estimates unless marked measured.

## 1. Render-target size: the 16k limit is now reachable, the page cap is the real guard

**Now.** `play/index.html` `omwRenderSize()` (~line 2721) caps the canvas at `__maxPixels` (4 MP) times the
SSAA factor, hard-capped at `__maxRenderPixels` (5.5 MP); the boot path (~2745), the resize timer (~2813) and the
live SSAA path (~2864) all apply it. OT3-1790 (`wg_adapter.hpp` `wantedMaxTexture2D`, `omw_webgpu.cpp:374-379`)
makes the device ask for the adapter's `maxTextureDimension2D` up to 16384, so a 9144x3936 canvas no longer makes
`omw-depth` / `omw-pp-scene` / `omw-pp-depth` invalid.

**Answered in pass 321:** SDL multiplies the page's device pixels by the DPR again, and sizes the canvas from the CSS box on
every resize. OT3-1799's clamp hides that from the canvas but not from the engine. Cause, consequences and fix:
[`canvas-size-one-owner.md`](canvas-size-one-owner.md).

**Open question (pass 309).** 9144x3936 is 36 MP, 6.5x the page's 5.5 MP hard cap. So a live canvas got past
`omwRenderSize`: candidates are a `__maxPixels`/`__maxRenderPixels` override, SDL/emscripten resizing the canvas
element itself (fullscreen or the DPR-change path without the cap), or a canvas size read before the cap ran.
Until that path is found, OT3-1790 trades "blank world" for "36 MP of render targets".

**Cost of a 36 MP canvas** (WebGPU, per frame-size target): RGBA16F HDR scene 288 MB, depth32 144 MB, pp-depth
144 MB, ping-pong/bloom chain about 1.3x scene, so roughly 0.8-1 GB of GPU memory before textures. On an iGPU
that shares system RAM this is the tab kill; on a 4 GB dGPU it is device loss on the first allocation spike.

**Guard to add (P1, small, page + engine):**
- Clamp at the one choke point, `Module._omw_set_resolution` and the SDL window create: refuse anything over
  `__maxRenderPixels` and log `[resize] clamped WxH -> wxh` (so the OT3-1790 path shows up in telemetry).
- Engine side, clamp each frame-size render target to `min(maxTextureDimension2D, sqrt(budget))` and render the
  scene at the clamped size with the existing scene render scale (the tier already lives engine-side). The
  shadow path already does this for `?shadowres=16384` (`wg_shadows.hpp:402`, "generic path clamps and logs").
- Budget by tier: low 2.5 MP, mid 4 MP, high 5.5 MP (the existing caps) — never the 16k device limit.
Proof: s1712 (pass 308 spec) plus a `[resize] clamped` line on a forced 9144x3936 window.

## 2. Render-target creation failure on weak devices (black frame, no shadows)

**Now.** A failed `createTexture` is not checked at creation: WebGPU returns an invalid object and reports the
error through `onUncapturedError` (`omw_webgpu.cpp:250`), which the page counts (`omwWebGpuError`, OT3-255); only a
burst over `OMW_GPU_ERROR_LIMIT` sends the tab to WebGL2. An out-of-memory on one target (shadow array 4096^2 x 3-4
layers = 192-256 MB depth32; HDR scene; water reflection RTT) gives:
- shadow array invalid: every shadowed draw's bind group invalid — black or missing world, error burst, fallback
  to WebGL2 after the limit (seconds of black);
- pp-scene invalid: black frame with HUD on top; water RTT invalid: black water.
The player sees a black screen for a few seconds, then a reload into WebGL2, and the 14-day sticky (OT3-1499)
keeps them there even when the cause was one oversized target.

**Guard to add (P1, medium, engine; `wasm-build/webgpu` is not touched by this ticket):**
- Wrap render-target creation in `pushErrorScope("out-of-memory")` / `popErrorScope` (async; resolve on the next
  frame) and keep a fallback ladder per target: shadows 4096 -> 2048 -> 1024 -> off; water RTT -> sky-only
  (OT3-1692) -> off; HDR scene RGBA16F -> RGBA8 (bloom off); render scale -0.25 steps to 0.5.
- Log `[gpu] rt-oom <label> WxH fmt -> step` and count it on the telemetry line, distinct from device loss, so
  the 14-day sticky is not set for an OOM that a smaller target fixed.
- Also check `device.limits.maxBufferSize` / `maxStorageBufferBindingSize` before allocating the 256 MiB buffer
  arenas (some Android/ARM adapters report 256 MiB exactly or less).
Cost: about 1-2 days; 0 ms per frame (scopes only at (re)creation).

## 3. WGSL download (2.9 MB br now, ~4.9 MB with hotfix 15 keys)

**Now.** Every WebGPU client downloads the whole baked WGSL corpus before the first frame (readiness audit
section 3). The prewarm (OT3-1792) needs only what this player drew last time.

**Fix options (P2):**
- Split by family: objects / terrain / water / sky+weather / VFX / post. Fetch objects+terrain+sky at boot
  (the first exterior frame), the rest in the background during the loading screen; a miss before its pack
  arrives takes the existing OT3-1787 path (one skipped draw) and then compiles.
- Split by tier: a low-tier pack without the HDR/PBR/bloom permutations (about a third of keys).
- Cost: 2-3 days (bake tool + page loader); saves 1.5-3 MB br on first boot, nothing on warm boots
  (HTTP cache). Risk: a family fetched late shows the one-frame pop OT3-1789 fixed; keep the boot set generous.

## 4. CPU-side memory and the wasm heap

**Now.** `link-openmw.sh`: `INITIAL_MEMORY` 1.5 GiB, `MAXIMUM_MEMORY` 16 GiB (wasm64), growth on. The page
tiers the LRU by `navigator.deviceMemory` (~3768; Firefox/Safari report none and land on mid). WebGPU keeps the
decoded CPU copy of every image (K1 excludes WebGPU) plus the 256 MiB buffer arenas, so a WebGPU tab peaks
above WebGL2 for the same scene. The page already handles growth failure (`[mem] oom`, fatalOverlay "The game ran
out of memory", ~6113) and a boot-time `WebAssembly.Memory(): could not allocate memory` (two retries, ~6313).

**The four "out of wasm memory" browsers live.** No per-client log of them is in the repo; from the code paths
they are one of: (a) the boot reservation (1.5 GiB shared memory) refused — retried twice, then a real shortage,
typical of 32-bit-address-space or 4 GB machines; (b) growth refused mid-game (`growFailed`). Read the `[mem] oom`
lines' `tier`, `peakMb` and renderer for those four before choosing. Likely fixes, in order:
- **Drop the CPU image copies on WebGPU (K1 for WebGPU, P1):** once the GPU texture is uploaded and no
  reupload path needs it (device loss already reloads), unref the `osg::Image`. Biggest single saving
  (hundreds of MB in a city); needs a rebake.
- **Arena size by tier (P1, small):** 256 MiB arenas -> 64 MiB on low, 128 on mid, growing on demand.
- **Lower `INITIAL_MEMORY` on low tier (P2):** needs a second link or a page-side `Memory` the module imports;
  1.5 GiB -> 1 GiB lets (a) boot on 4 GB machines. Measure `[mem]` peaks first (memory-budget.md).
- **Low tier on WebGPU = WebGL2 (P2, config only):** if the four are all low-tier WebGPU, route low tier to
  WebGL2 in `[renderer]` until K1-for-WebGPU lands.

## 5. Tab kills are invisible

On Safari macOS and Android an OOM kills the tab: no device-lost, no error, so the page never falls back and
telemetry never hears of it. Add the pass 271 sticky mark: write `opentes3-boot-pending={engine,renderer,t}` at
boot, clear it on the first frame plus 60 s; a next boot that finds it counts `[boot] previous tab died
(renderer=webgpu)` and, after two, prefers WebGL2 for that browser for a day. P1, small, page only.

## Ranked

| # | item | priority | cost | needs |
|---|---|---|---|---|
| 1 | Find how a 36 MP canvas got past `omwRenderSize`; clamp at `_omw_set_resolution` + per-target clamp | P1 | 0.5-1 day | rebake (engine part) |
| 2 | RT OOM error scopes + fallback ladder; OOM not counted as device loss | P1 | 1-2 days | rebake |
| 3 | Boot-pending sticky mark (tab kills counted, two -> WebGL2) | P1 | 0.5 day | page only |
| 4 | K1 for WebGPU (drop CPU image copies) + arenas by tier | P1 | 1-2 days | rebake |
| 5 | Read the four live `[mem] oom` lines; route low-tier WebGPU to WebGL2 if they cluster | P2 | config | maintainer call |
| 6 | WGSL split by family / tier | P2 | 2-3 days | rebake + bake tool |
| 7 | Low-tier `INITIAL_MEMORY` 1 GiB | P2 | 1 day + measure | relink |

No HUD change: the existing out-of-memory overlay is the only player-facing text. Multiplayer risk: none beyond a
reload (rejoins in place). Licensing: none.
