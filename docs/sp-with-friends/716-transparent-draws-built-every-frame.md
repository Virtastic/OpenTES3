# 716. WebGPU built every transparent draw from nothing in every frame

- **Where:** `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` (`keepableBins`), `wasm-build/webgpu/wg_keep.hpp`.
- **Who is affected:** everyone on WebGPU, on every tier, by how many blended things are in view: soft-edged
  leaves, webs, banners, windows, faded actors. Only frame time.
- **Severity:** medium.
- **Ticket:** OT3-2250.

## Cause

WebGPU keeps the draw of something that did not change (OT3-1029), except in a render bin with a state of
its own, which the check does not look into. The comment said OpenMW's frame has no such bin. It has:
OSG gives its back-to-front bin a state for the old fixed-function alpha test. Our OSG is built without
the fixed-function pipeline, so that state is empty, but it was still there, and it ruled out every
transparent draw in every browser.

## Fix

A bin's state counts only when it holds something. The distortion bin's does and is left as it was.

## Proof

`wg_keep_test.cpp` (`binStates`) for what counts as empty, and `webgpu-perf.test.ts` for its use. That the
state is empty was read in OSG's `RenderBin.cpp` and in the `osg/GL` header of our build. How many draws
of a frame this is has not been counted, and the gain has not been measured.

Needs an engine rebake. `?wgkeep=0` draws everything in full, for a comparison.
