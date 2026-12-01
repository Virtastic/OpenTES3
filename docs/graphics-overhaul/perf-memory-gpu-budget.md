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
