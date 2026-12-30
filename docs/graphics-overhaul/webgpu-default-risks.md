# WebGPU as the default for every browser family: risks the harness cannot see (pass 271)

Status: notes only (OT3-1065). Context: the maintainer made WebGPU the live default for all six families
(`[renderer] webgpu="default"`, `webgpuFor` = chrome-desktop, chrome-android, edge, firefox, safari, other,
served by GET /worlds; DECISIONS-PENDING row 29). The harness proves only Chrome on Linux on an Intel Arc
A750 (Mesa iris / Dawn Vulkan), plus the fallback paths in s1613. Everything below is outside that.

## What the page already does (play/index.html)

- `omwBrowserFamily(ua)`: Edg/ -> edge; Firefox/ -> firefox; Chrome|Chromium -> chrome-desktop or
  chrome-android; Safari + Version/ -> safari; anything else -> other (Chrome on iOS, `CriOS`, lands in
  `other`; Samsung Internet and Opera carry `Chrome/` and land in chrome-*).
- `omwWebGpuProbe`: `no-navigator-gpu`, `request-adapter-threw`, `request-adapter-failed`, `no-adapter`,
  `missing-feature:<f>` (required = `texture-compression-bc` only; optional float32-filterable,
  depth32float-stencil8, clip-distances, timestamp-query), `software-adapter` (OT3-960 names plus the
  browser's isFallbackAdapter). Each falls back to WebGL2 with one `[renderer]` line and
  `rFallback=<reason>` on the [telemetry] line.
- While running: `device-lost`, `gpu-errors` (rate limit), `gpu-errors-pipeline`, `start-failed`,
  `start-refused` -> reload onto WebGL2 for the tab (`failed-this-tab:*`). `device-lost` and
  `gpu-errors-pipeline` are sticky for 14 days per browser (OT3-1499, `failed-this-browser:*`) on a
  policy boot. Kill switch: `webgpu-off` file / `webgpu="off"`.
- Telemetry (`omwRendererTelemetry`): `renderer= rAsk= adapter= adapterDesc= gpuSw= rFallback= gpuLost=
  gpuErr=` plus the shared `fps= worstFrameMs= frameMs= tier= heapMb= usedMb= peakUsedMb=`. WebGPU has
  no GPU timer in the line (`gpuMs` is WebGL2-only), so cross-renderer cost is compared on fps/frameMs.

## Risks by family

| family | risk the harness cannot see | what happens today | exclude from webgpuFor? |
|---|---|---|---|
| **firefox** | Firefox's WebGPU (wgpu) is the youngest stack: shipped on Windows first, macOS Apple silicon later, Linux/Android behind it; different validation rules from Dawn, different shader translator (naga), different error and device-loss behaviour. Zero harness coverage: every WebGPU proof is Dawn. A validation difference shows as `gpu-errors-pipeline` on the first frame or as wrong pixels that raise no error at all (the parity bar s1000-s1013 never ran on it). | Missing API -> `no-navigator-gpu`, fine. Present but divergent -> errors -> reload to WebGL2, sticky 14 days; silent misrender -> nothing. Every Firefox player pays one failed boot before the sticky fallback. | **Yes, exclude for now.** Re-add once `renderer=webgpu` rows from Firefox show `gpuErr`/`gpuLost`/fps no worse than its WebGL2 rows, or a manual Firefox parity pass (s1000-style stills) on Windows. |
| **safari** | Safari 26 ships WebGPU (Metal). iOS/iPadOS GPUs lack BC compression; Apple silicon Macs expose it. Mac memory pressure kills the tab (WebContent jetsam) instead of a device-lost, so the page never learns and never falls back; wasm64 needs a Safari that supports MEMORY64 at all. | iOS: `missing-feature:texture-compression-bc` -> WebGL2 (correct). macOS Apple silicon: WebGPU runs, untested. A tab kill is a reload into WebGPU again (no sticky mark). | Keep, but watch. If Mac telemetry shows repeated boots without a 5 s line, exclude. Candidate ticket: mark "boot started on WebGPU" in localStorage and treat a second unfinished boot as sticky. |
| **chrome-android** | ARM GPUs (Adreno, Mali, PowerVR) almost never expose BC; Android Chrome tabs are killed by the low-memory killer at far less than desktop; the 256 MiB buffer arenas plus the wasm heap stack on top of the GL path's budget. | Nearly all: `missing-feature:texture-compression-bc` -> WebGL2 after one adapter probe (tens of ms). The rare BC-capable device runs WebGPU with the same tier budget as WebGL2. | Not needed (the feature gate already excludes it), harmless to keep. Exclude only if Android rows show `renderer=webgpu` with tab kills. |
| **chrome-desktop / edge, integrated GPUs** | iGPU device loss (Windows TDR, DXGI_ERROR_DEVICE_HUNG, OT3-1499's case), driver blocklists, dual-GPU laptops where `high-performance` is ignored, old Intel UHD under D3D12. God rays on high add ~0.8-1.2 ms on iGPUs (row 28). | Loss -> reload to WebGL2, sticky 14 days. Blocklisted -> `no-adapter` or software -> WebGL2. | Keep. This is the family the default was proven for. Watch `gpuLost` rate per `adapterDesc`. |
| **chrome-desktop on Linux** | Chrome's WebGPU on Linux needs Vulkan and is still flag-gated on many drivers; NVIDIA proprietary + Vulkan is untested. | `no-adapter` -> WebGL2. | Keep. |
| **other** | Chrome on iOS (WebKit, no BC), niche browsers, embedded webviews; UA classification is a guess. | Mostly `no-navigator-gpu` or missing BC -> WebGL2. | Keep (nothing to gain by excluding; nothing breaks). |

Adapters without the required feature: the only required feature is `texture-compression-bc`, and its
absence is a clean fallback on every family. No family needs excluding on that ground.

## Recommendation

- **Exclude `firefox` from `webgpuFor`** (live config only, no rebake): it is the one family where
  WebGPU is present on real machines, untested by any proof, and likely to diverge silently. Everything
  else either falls back cleanly before the first frame or is the proven stack.
- Watch Safari on macOS (tab kills invisible to the page) before deciding.
- Candidate tickets (Backlog, link OT3-1065): (1) an `fx=` field on [telemetry] naming the post effects in
  the chain (godrays, volfog) so a row 28 regression can be split from a renderer regression; (2) a
  "boot never reached a frame" sticky mark for tab kills; (3) a Firefox WebGPU parity pass by hand.

## The Firefox parity run (OT3-1733, January session; written, not run)

By hand is not needed any more: the harness drives Firefox (`wasm-build/firefox-cdp.mjs`), and s98, s80, s2216 passed there on
WebGPU on 24 December. The seven scenarios that compare the renderers run there too, Firefox's WebGPU against Firefox's own WebGL2:

    HARNESS_BROWSER=firefox HARNESS_IMAGE=openmw-harness-peer:firefox HARNESS_RENDERER=webgpu SCENARIOS="s1012 s1011 s1010 s1013"
    HARNESS_BROWSER=firefox HARNESS_IMAGE=openmw-harness-peer:firefox HARNESS_RENDERER=both SCENARIOS="s1001 s1002 s1000" HARNESS_BUILD_IMAGE=0

each with `HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_GPU=intel` and the engine and peer of one commit (a test build). About 100 minutes
(a guess: 80 in Chrome). The pictures go to `harness-out/<dir>-firefox/`.

- **s1012 first, and stop if its WebGPU pictures are "not a rendered scene":** nobody has yet taken a picture of a WebGPU canvas over
  Firefox's own protocol. Then the run says nothing about the renderer, and the pictures have to be taken another way.
- **What decides:** a `[gpu] error type=` line, a pair outside its bar, a held pair (s1000, s1001: rain, thunder, waves, rings) under 0.97.
  A pair that is as red in Chrome is no fault of Firefox: play the same scenario there before a ticket is written.
- **What it cannot say:** it is Firefox on Linux, where wgpu draws through Vulkan and WebGPU is off for players. Players have it on Windows
  (Direct3D 12) and on Macs (Metal). A shader Firefox's translator reads wrongly shows here; a fault of the driver side does not.
  Nor speed: Firefox keeps to 60 frames a second, and the adapter has no name there.
- **Green:** Firefox stays in `webgpuFor`. **Red in something players see:** take `firefox` out of the live list until it is mended
  (config only; the maintainer's decision).
