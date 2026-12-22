# 1316: a loss the browser calls "destroyed" left the last picture standing

- **Where:** `wasm-build/webgpu/omw_webgpu.cpp` (`onDeviceLost`), `wg_adapter.hpp` (`lossIsReal`).
- **What:** the engine ignored every loss with the reason `destroyed`, as its own doing. It never destroys the device it
  runs on. WebKit gives that reason for a device that was lost before the page asked for its `lost` promise
  (`Source/WebGPU/WebGPU/Device.mm`, `resolveDeviceLostPromise`, main branch, 2026-12-22). Then no overlay, no reload:
  a black or frozen picture for good.
- **Who:** Safari (WebAssembly memory64, which the game needs, is there since 27.3). Chrome and Firefox say `unknown` for
  a loss of their own. **Severity:** high for that player, rare.
- **Fix (OT3-2443, engine rebake):** `destroyed` about the device that draws is a loss like any other. It is still
  ignored for a device given back at a refused start.
- **Proof:** `wasm-build/webgpu/test/wg_adapter_test.cpp` (failed first: no such rule). Not run in Safari: none here.
