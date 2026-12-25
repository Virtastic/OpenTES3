# 266: WebGPU default, a browser without a WGSL language feature reloads mid-game at the first water

- **Where:** `play/index.html` `/*RENDERER*/` (`OMW_GPU_FEATURES`, `omwWebGpuProbe`);
  `wasm-build/webgpu/wgsl/templates/core/ripples_{blobber,simulate}.comp.wgsl`;
  `osg_wgpu_bridge.cpp` `recordRipples`.
- **What:** the water ripples run on WebGPU as two compute dispatches whose modules read an
  `rgba16float` storage texture (`texture_storage_2d<rgba16float, read>`). That needs the WGSL
  language feature `readonly_and_readwrite_storage_textures` (Chrome 124+). The page probe checked
  adapter features (BC, software adapter) but never `navigator.gpu.wgslLanguageFeatures`.
- **Reproduce (analysis):** WebGPU is now the default for every browser family. A browser that
  exposes WebGPU but lacks the feature boots on WebGPU; the first frame with water in view (Seyda
  Neen, the first exterior) builds an invalid compute pipeline; the uncaptured errors trip
  `omwWebGpuFail`, the tab shows "Switching graphics to WebGL2" and reloads (online: drop and
  reconnect in front of friends); a pipeline-type error is remembered for 14 days.
- **Who:** players on a WebGPU browser without the feature. Which shipping browsers lack it is
  not measured (check `navigator.gpu.wgslLanguageFeatures` on Firefox 141+ and Safari 26).
- **Severity:** medium (a forced reload and a degraded renderer, no data loss).
- **Fix:** `OMW_GPU_FEATURES.wgsl = ['readonly_and_readwrite_storage_textures']`; the probe refuses
  with `missing-wgsl:<feature>` when the browser lists its language features and one is missing,
  so the tab starts on WebGL2 instead of failing mid-game. A browser with no such attribute is not
  judged (the running fallback still applies). Page only: no engine rebake, no peer rebuild.
- **Proof:** `server/test/renderer-select.test.ts` (finding 266 test; fails before: no `wgsl`
  list, the lacking browser was `ok`). OT3-1730.

## Checked in the same pass, no finding

Invisibility/chameleon on a friend (OT3-1538 mirrors the override material as uniforms, the bridge
honours OVERRIDE), night eye (ambient through the state updater, renderer-neutral), a friend's
Light spell (light-list block recorded), the local map and its fog, the global map cpuCopy, F12 and
save thumbnails (WG12 readback), the sun glare (OT3-925 parity), the hidden GL context's loss
listener (`omwRouteGlContext`), eye adaptation (omwfx, not LuminanceCalculator), every
`drawImplementation` override (recorded or a documented no-op).
