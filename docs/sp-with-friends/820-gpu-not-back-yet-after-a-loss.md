# 820: after a lost device the page asked the GPU once, while the browser was still restarting it

- **Where:** `play/index.html` (`omwWebGpuProbe`, `omwSelectRenderer`), `wasm-build/webgpu/omw_webgpu.cpp`
  (`onAdapter`, `onDevice`, `onDeviceLost`).
- **What:** since OT3-1823 a lost device reloads into WebGPU. That page load asks for an adapter a second or two
  after the GPU process died. The first null answer meant WebGL2 for that load. A device that was refused, or dead
  on arrival, passed the page's check (it only looked at the adapter) and ended in the engine as `start-failed`,
  which is WebGL2 for the rest of the tab.
- **Who:** anybody whose GPU hangs or whose driver resets. Live 2026-12-10 to 12-22 (the version before OT3-1823):
  5 losses in 1017 sessions, one of them a refused `requestDevice` at the first start (Intel gen-9, D3D12,
  `dxil.dll` did not load). How often a reload meets a GPU that is not back was not measured.
- **Severity:** high for those players: the picture they get back is the other renderer.
- **Root cause:** one answer was taken as final. Chrome answers a request it cannot serve yet with null or with a
  device that is lost already, and an adapter can be used for one device only, so asking the same one again is
  no use either.
- **Fix (OT3-2078; the page half needs no rebake, the engine half does):** a load within 2 minutes of a loss, or
  after a start that killed the tab, asks until a device works (7.5 s at most, behind the loading screen). The engine
  tries a refused start four times with a fresh adapter each time, the last one without the optional features. Any
  other load asks once, as before.
- **Proof:** `server/test/webgpu-start.test.ts` and `wasm-build/webgpu/test/wg_adapter_test.cpp` (both failed first).
  Scenario s1997 injects all four answers in a real browser. On 2e333f582 the client came back on WebGPU, but the scenario
  looked before the engine had asked its last time and failed; it waits for that now and has not run again yet.
- **Not covered:** Chrome refuses a site that lost the GPU twice within 2 minutes until the player loads the page
  again or 2 minutes pass; that load is on WebGL2 and the next one asks for WebGPU again.
