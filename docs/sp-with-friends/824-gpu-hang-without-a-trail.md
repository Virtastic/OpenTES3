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
  passes, 23 new pipelines), 2 more behind it; last finished: frame 10 in 40 ms (...)`. What the time means
  is said below. `[gpu]` lines reach the server's log.
- **More in the same line (OT3-2107, 24 December, engine and page, not compiled, not run):**
  `[gpu] at the loss: less than 2 s: frame 12 was sent 640 ms before and did not finish (4005 draws, 47 passes, 23 new
  pipelines, 90 MB written), 2 more behind it, new with it: Shadow x2 64 MB, Water 16 MB, omw-vertex-arena 256 MB; last finished: ...`
  - How long the oldest frame that may not have finished can have run at most. "Less than 2 s" is no long frame **on Windows**, which ends a
    piece of work after 2 s. Other systems end work earlier, and a loss can come from outside (another program, a driver's update). "About
    2 s or more" is a long frame, a card that got stuck on one bad command (Windows notices that only when its 2 s are over), or a page that
    stood still; the line cannot tell those apart.
  - Only one frame at a time is watched. Frames sent behind it may still run when the next one is watched: the line names them
    ("nor perhaps 2 nobody watched, from frame 13 on, sent 2984 ms before") and the time counts from the first of them.
  - What was made since the watched frame before: shadow maps, water, post and depth targets, other render textures (local map, composite
    maps), a vertex or index buffer that grew. These are the suspects above.
  - A card that hangs and reports no loss (finding 1319) now leaves the same as `[gpu] at the hang:` before the page starts anew.
  - The work beside sending a frame: three numbers that were counted already, and a note when a target is made.
- **Proof:** `wasm-build/webgpu/test/wg_losttrail_test.cpp` (failed first). A real loss needs such a GPU.
- **Next:** after the next bake is live, read the line of the next hang and fix that: look at what was new with the
  frame, whatever the time says. The split below helps only if the time is about 2 s or more and the frame also held much work (draws, passes, MB).
- **What one submit holds (read 2026-12-23):** the whole frame. `endFrame` sends one command buffer with the shadow cascades,
  composite maps, water cameras, scene and post passes, and Dawn runs each submit as one D3D12 command list, together with the
  textures and buffers written since the submit before (Dawn's `QueueD3D12.cpp`). Windows judges its 2 s on that one piece. Most new pipelines are
  already made off the main thread (at most two a frame on the spot), so they are not the likely long part.
- **Mended on trial for the release of 1 January 2027 (OT3-1499, engine rebake, not played):** on the two families that were lost,
  Intel gen-12lp and xe-lpg, a frame goes to the card in up to 8 pieces, cut between passes after 300 draws or 6 passes
  (`wg_split.hpp`). Same passes, same order, same uploads before them, so the picture is the same. `?wgsplit=1` does it on any card,
  `?wgsplit=0` nowhere. **It helps only if the hang is too much work in one piece; nobody has seen it stop one.**
  - What it gives in any case: the loss line now ends with `1 of its 5 pieces finished, the next began with water`, so the next hang
    says which part of the frame it was (shadows, water, a texture, the scene, the canvas).
  - Proof: `wg_split_test.cpp` and `wg_losttrail_test.cpp`; to see in a browser: the same scene with `?wgsplit=0` and `=1`, no
    difference in the picture and no `[gpu]` error.
