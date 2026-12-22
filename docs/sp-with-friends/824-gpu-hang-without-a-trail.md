# 824: Intel Xe laptops hang in the first frames outdoors, and the log does not say on what (open)

- **Where:** WebGPU, D3D12, Intel gen-12lp and xe-lpg (`wasm-build/webgpu/wgpu_scene.cpp` `endFrame`,
  `omw_webgpu.cpp` `onDeviceLost`).
- **What:** the device is lost with `DXGI_ERROR_DEVICE_HUNG` within the first frames of an exterior, right after the
  terrain line. Live 2026-12-10 to 12-22: 3 hangs in 43 exterior starts on those GPUs, none in about 200 exterior
  starts on all others. No other hang was seen.
- **Severity:** high for those players: the game stops at the first step outdoors. Since OT3-1823 the page comes back
  on WebGPU with lighter graphics (shadow maps halved, scene x0.75).
- **What the three have in common:** many things are new in those frames: composite maps, the shadow array growing
  from one layer to two, the water cameras, the local map, the post targets, the first pipelines of the terrain. In one
  of the three the vertex arena also grew to 256 MiB. Dawn's own list of workarounds for these GPUs (depth texture
  clears, clearing before query resolves) covers driver faults of this kind; no use of ours outside it was found.
- **Root cause: not known.** In one case start to loss looks like 1.2 s, short of Windows' 2 s limit, which
  points at a fault rather than at too much work; the order of the log lines is not certain enough to say so.
- **What was done (OT3-2107, engine rebake):** the engine watches one submit at a time (one callback every few frames).
  With a loss it prints `[gpu] at the loss: frame 12 was sent 2200 ms before and did not finish (4005 draws, 47
  passes, 23 new pipelines), 2 more behind it; last finished: frame 10 in 40 ms (...)`. More than about 2000 ms means
  the work must be split; much less means one of our commands. `[gpu]` lines reach the server's log.
- **Proof:** `wasm-build/webgpu/test/wg_losttrail_test.cpp` (failed first). A real loss needs such a GPU.
- **Next:** after the next bake is live, read the line of the next hang and fix that.
