# Memory: the wasm heap, the GPU budget and what graphics changes would cost

Area: performance. Tickets: OT3-642 (tab memory budget), OT3-920 (WebGPU hidden-context RTTs).
Priority: **P1** (cut the high tier's 256 MB shadow map by two cascades of 4096, see
`shadows-reach-softness.md`), **P2** (a GPU memory line in telemetry).

## Current state

- **wasm heap:** `INITIAL_MEMORY=1610612736` (1.5 GiB), growth on, MEMORY64 with a 16 GiB JS API cap
  (`wasm-build/link-openmw.sh:280-293`). Every live session in the last 24 h reports `heapMb=1536`
  (it never grew: the telemetry line, VPS logs 2026-12-01).
- **Tab budget** (`play/index.html` `omwMemory`): low 2048 / mid 3072 / high 4096 MB, provisional,
  measured by s742 (OT3-642).
- **The biggest single GPU allocations** (by the page's settings):
  - shadow map `DEPTH_COMPONENT32F`: high 8192^2 = 256 MB, mid 64 MB, low 16 MB;
  - water reflection + refraction RTTs at `rtt size` 1024 (high/mid): ~4 MB each colour, plus depth;
  - post targets at render size (scene, depth, ping-pong): ~8 MB each at 1080p RGBA8;
  - textures: retail DDS are 155.6 MB in total in the BSAs, compressed on the GPU (S3TC), only the
    resident set uploaded;
  - streamfs LRU: 48/96/192 chunks x 2 MB (JS side, not GPU).
- **WebGPU dual engine:** the hidden GL context used to allocate every RTT too (2x shadow memory,
  512 MiB on high); OT3-920 shrinks them to 1x1 (unbaked).
- **Firefox + WebGPU:** Firefox's WebGPU throws on `writeBuffer`/`writeTexture` from a wasm heap
  larger than 2 GB (Mozilla bug 2022805, open as of late 2026-11; Roblox caps Firefox heaps under
  2 GiB). Our heap starts at 1.5 GiB and can grow: a Firefox WebGPU opt-in can break after growth.
  The rollout (`docs/WEBGPU.md` WG16) has no Firefox family yet; keep it that way until that bug is
  fixed, or cap the heap on Firefox WebGPU.

## Improvement 1 (P1): shadow memory

Two 4096 cascades instead of one 8192 on high: 128 MB instead of 256 MB with a longer reach
(`shadows-reach-softness.md`). The single biggest memory lever in the renderer.

## Improvement 2 (P2): measure GPU memory in the field

The harness measures VRAM through DRM fdinfo (`wasm-build/gpu-memory.mjs`), but live clients report
nothing about GPU memory, and the tab-kill risk on 8 GB laptops is GPU + heap together. Add to
`[telemetry]`: the engine's own estimate of texture + RTT bytes (OSG knows each texture's size;
a running sum in the image/texture managers) and WebGL context-loss counts (already handled, not
counted). Page + engine: 1-2 days; engine rebake for the estimate.

## Costs of the overhaul items (summary)

| item | GPU memory | heap |
|---|---|---|
| mips for the 137 no-mip textures (RGBA8 route) | + a few MB in practice | - |
| SMAA | +~8 MB at 1080p + 2 small LUTs | - |
| half-res SSAO | +~2 MB | - |
| RGBA16F scene | +~8 MB at 1080p | - |
| MSAA 4x under post | +~64 MB at 1080p | - |
| two 4096 cascades (high) | -128 MB | - |
| texture atlas (OT3-211) | ~0 (same blocks) | transient during build |
| normal maps (if ever hosted) | ~x2 texture memory | + streamed bytes |

## How-to

Order: P2's field number first (page-only, ships without a rebake) -> P1 (the shadow cascades, owned by
`shadows-reach-softness.md`) measured with it -> P3 (the Firefox WebGPU guard, page-only, before any Firefox family).

### P1 (P1): shadow memory, two 4096 cascades on high

The engine work and its tests are `shadows-reach-softness.md`'s how-to (OT3-1048). The memory side:

1. `play/index.html` TIER table (:2982): high `shadowRes: '4096'` and a new `shadowMaps: '2'` (mid and low `'1'`);
   `number of shadow maps` (:3123) reads `TIER.shadowMaps` when `?shadowmaps=` is absent. Per tier: low 1 x 2048
   (16 MB), mid 1 x 4096 (64 MB), high 2 x 4096 (128 MB, from 256 MB).
2. `wasm-build/look-ab.mjs` `SETTING_OF`: add `shadowmaps: ['Shadows','number of shadow maps', String]` and
   `shadowres: ['Shadows','shadow map resolution', String]`; a variant `high-2x4096` in the OT3-956 ticket.
   `server/test/lookab.test.ts` checks the page writes them.
3. Measure: s990 `MEASURE_LOOK_TICKETS=956` on the bake that carries the cascades. Its index.json records GPU memory per
   boot (`wasm-build/gpu-memory.mjs`, DRM fdinfo VRAM on the Arc). Pass: the high-2x4096 boot uses >= 100 MB less VRAM
   than high-base, and its street/ground shots show shadows past 15 m. Then s742 `MEASURE_TIER=high` (tab memory, its
   heap budget) unchanged or lower.

Cost: high -128 MB GPU; one more shadow pass of CPU culling (the cascades note budgets it); mid/low unchanged. Needs:
the engine rebake of OT3-1048 (+ WG5 for its shader change); the TIER edit alone is page-only.

### P2 (P2): GPU memory in the field (page-only first)

The engine estimate the note proposes needs a rebake; the page can count the same bytes from the GL calls, and the
server already turns the telemetry line into metrics.

1. **Count allocations** in the page's WebGL2 context hook (`play/index.html`, the `getContext` wrapper that holds
   `?glcount=1`, :508-525), always on: wrap `texStorage2D/3D`, `texImage2D/3D` (level 0 with a size),
   `compressedTexImage2D`, `renderbufferStorage(Multisample)`, `bufferData`, and the matching `deleteTexture`,
   `deleteRenderbuffer`, `deleteBuffer`. Find the target object with `getParameter(TEXTURE_BINDING_2D` and kin) at
   allocation time only (no `bindTexture` wrap: that is the hot path), keep bytes per object in a `WeakMap`, sum into
   `window.__omwGpuBytes = {tex, rb, buf}`. Bytes: the sized format's size x levels (x 4/3 for a full mip chain);
   S3TC by block size. Allocation calls are rare (load, resize), so the cost is nil in play.
2. **Telemetry fields** in the 5 s line (`play/index.html:1032`): `gpuTexMb= gpuRbMb= gpuBufMb=` and `glLost=` (a
   counter in the `webglcontextlost` listener, :1534; the page reloads after it, so also send it in the `[mem]` line
   before the overlay). WebGPU: the bridge already reports `gpuLost`/`gpuErr` (`omwRendererTelemetry`, :1720); add its
   own texture/buffer byte sums there when it has them.
3. **Server:** extend `server/src/net/http.ts` (`HEAP_RE`, :474) to read `gpuTexMb` + `gpuRbMb` and observe a new
   `opentes3_client_gpu_mb` histogram by tier in `server/src/metrics.ts` (beside `clientHeap`, :838). Test:
   `server/test/clientmemory.test.ts` (a line with and without the fields). `ci/capped.sh 4 -- npx tsx --test
   test/clientmemory.test.ts`.
4. **Check the estimate** against the harness's real VRAM: s742 per tier (add a `gpuProcessMemory()` sample per minute
   beside the heap, as s990 does per boot); pass when `gpuTexMb + gpuRbMb` is within 25% of the fdinfo VRAM.

Cost: CPU nil; memory a WeakMap; download nil. Needs: no engine rebake (page), a peer image rebuild for the server
metric (the gateway is in the `openmw-mp` image).

### P3: keep Firefox off WebGPU above a 2 GB heap

Mozilla bug 2022805 (`writeBuffer`/`writeTexture` from a wasm heap over 2 GB) breaks Firefox WebGPU after growth; the
heap starts at 1.5 GiB (`wasm-build/link-openmw.sh:281`, `INITIAL_MEMORY=1610612736`). In `omwRendererDecide`
(`play/index.html:1682`): when `omwBrowserFamily(navigator.userAgent) === 'firefox'` and WebGPU was chosen, fall back
with reason `firefox-heap-2g` unless `?ffwebgpu=1` (QA). Test: `server/test/renderer-select.test.ts` (a Firefox UA with
`?renderer=webgpu` falls back; with `?ffwebgpu=1` it does not). Remove the guard once the bug is fixed in release.
Cost: none. Page only.

### Per-tier memory budget the overhaul must fit (for every other how-to)

| tier | tab budget (`omwMemory`) | shadow maps | post targets at 1080p | room left for realism items |
|---|---|---|---|---|
| low | 2048 MB | 16 MB | RGBA8 scene + depth ~16 MB | nothing that adds a full-size float target |
| mid | 3072 MB | 64 MB | + SMAA ~8 MB, half-res SSAO ~2 MB | RGBA16F scene (+8 MB), generated normal maps at half resolution |
| high | 4096 MB | 128 MB (after P1) | + RGBA16F, GTAO, god rays ~20 MB | full-resolution normal maps, 2x textures only on terrain/architecture |

Every how-to that adds a target or texture checks itself with s742 on its tier (end of tour within the budget, last
hour's slope <= 50 MB/h).
