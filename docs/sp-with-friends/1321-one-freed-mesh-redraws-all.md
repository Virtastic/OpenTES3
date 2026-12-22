# 1321. One mesh or texture streamed in or out had WebGPU build the whole frame from nothing

- **Where:** `wasm-build/webgpu/wgpu_scene.cpp` (`drawKept`, `matchRecord`), `wasm-build/webgpu/wg_moved.hpp`.
- **Who is affected:** everyone on WebGPU while walking, on every tier: the frames in which something is loaded or
  let go. Only frame time.
- **Severity:** medium.
- **Ticket:** OT3-2458.

## Cause

WebGPU draws what did not change from a record of the frame before (OT3-1029). A record names a mesh, its index
lists, shaders, textures and bind groups by address, so it must not be used once one of them is gone. The scene kept
three counters for that, which moved when *any* object was freed, *any* bind group released or *any* texture made,
and every record of the frame was refused when one of them had moved. The merge audit found the first; the other two
do the same.

## Fix

Beside each counter the scene now notes which object moved. When a counter has moved, a record asks whether
something it names is among them, and is refused only then. When nothing moved, nothing is asked. The notes are
counts in 4096 buckets of addresses: two addresses in one bucket can refuse a record too many, never one too few.
`?wgkeepnames=0` refuses all of them again.

## Proof

`scenekeep.test.ts` builds the real scene for the host and draws 120 meshes over 14 frames, three ways:

| what happens | draws kept before | after |
|---|---|---|
| another mesh and its texture come | 0 of 120 | 120 |
| that mesh is freed | 0 | 120 |
| its texture is freed | 0 | 120 |
| a texture that ten of them show is replaced | 0 | 110 |
| a mesh that is shown is replaced | 0 | 119 |
| the samplers change | 0 | 0 |

In all 14 frames each draw has the same pipeline, buffers, arguments, uniform bytes and texels as when everything is
drawn in full.

Not measured in a browser. `s2097` prints `held=` (records asked by name and kept) and `refused=` (refused by the
scene), a frame.

Needs an engine rebake.
