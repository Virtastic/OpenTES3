# GPU time per frame on WebGPU (pass 322)

> **Rebuild (pass 328): needed at the gate, step 1.** The gate limits graphics time on low. Every new pass has to write its two timestamps, or `gpuParts` hides it.

OT3-1065; ticket OT3-1893, committed on ot3-fan-b2-stalls, not baked yet.

**Why.** WebGPU is the default renderer, and every live line of it said `gpuMs=-`. So "+0 ms on the low tier" could not be checked
for any look that costs pixels, and nobody knows whether a slow player waits for the CPU or the GPU.

## What the draft does

| | where the browser has `timestamp-query` | where it does not |
|---|---|---|
| who | **227 of 229 live sessions** (2026-12-13..22, from the page's device line) | 2 of 229 |
| how | one frame every 500 ms: each pass writes a time when it begins and ends; the pairs are read back without waiting | on the same rhythm: the time from the submit to the queue's "done" callback |
| reported | `gpuMs=7.46 gpuMaxMs=12.3 gpuParts=shadow:1.0,before:0.0,scene:4.4,post:1.2,canvas:0.6` | `gpuMs=- gpuEstMs=11.3` |
| quality | a frame's time is good to about 0.1 ms: Chrome rounds timestamps to 0.1 ms | **from above only**: it holds queueing and the callback's delay. The window's smallest value, never more than a frame's share of the window |

- `gpuMs` runs from the first pass's beginning to the last one's end, so the passes that are not timed (depth resolve, mips,
  blit) are in it. `gpuParts` are the timed passes: shadow maps, what is drawn before the scene (water, local map, terrain
  composites), the scene, the effect chain, the canvas with the GUI. The parts need not add up to the whole.
- The server files it in `opentes3_client_gpu_frame_ms`, which now has a `renderer` label beside `tier`. **An estimate is never
  filed.** A dashboard that reads this histogram without the label sums both renderers.
- s989's `S989_WX` line ends in `gpuMs= gpuScene=`, so an A/B pair shows it.
- The estimate is also taken on machines with timestamps (in `__omwWgpuPerf.gpuEstMs`), so one run says how far off it is.
- `?gputime=0` turns it off for one boot.

## Cost

| | cost | how known |
|---|---|---|
| a frame that is not timed | one clock read and a test per pass, about 1 us | estimate |
| a timed frame (2 a second) | at most 128 timestamps, a copy of at most 1 KB, one map callback: under 0.05 ms CPU | estimate |
| GPU | a timestamp at a pass's edge does not split a pass | read, not measured |
| memory | 3 KB | from the code |
| WebGPU shaders | none; engine rebake | key checker |

Measure it with the pair it makes possible: s989 with and without `?gputime=0`, frame p50 within 0.05 ms.

## Checked and not checked

Host test `wg_gputime_test.cpp` (31 checks, under the address and undefined-behaviour sanitizers): unwritten and backward pairs, a slept machine, a failed readback, too many passes,
one frame in flight. Telemetry and metric tests pass. `wgpu_scene.cpp` compiles in g++ and clang, six modes. **Never run in a browser.** Upstream's
browser glue passes `timestampWrites` for both pass kinds; the version our emscripten pins was not read. If it did
not, the readings would all be invalid and the line would show the estimate.

## Proof

Any WebGPU run on the Arc: `gpuMs=` present; `gpuScene` rises with `?tier=high` against low; `gpuMs` stays under the frame time when
uncapped. Then live: `gpuMs` by `gpu=igpu` and tier decides aerial haze and sea state on low (row 64).

Sources: [timestamp-query and its rounding, Chrome 121](https://developer.chrome.com/blog/new-in-webgpu-121),
[developer features](https://developer.chrome.com/docs/web-platform/webgpu/developer-features).
