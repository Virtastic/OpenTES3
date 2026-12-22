# 1313: a graphics card that is lost after every load reloaded the page for ever

- **Where:** `play/index.html` (`__omwGpuReload`, the `webglcontextlost` handler).
- **What:** a lost WebGL context (the picture of a WebGL2 boot, or the hidden one behind WebGPU) reloads the page
  after 2.5 s, and nothing counted. Chromium stops such a page after its second loss in two minutes; no such rule was
  found in Firefox or WebKit. One crash of the GPU process also started two reloads, one for the device
  and one for the hidden context.
- **Who:** a machine with a failing card or driver. **Severity:** medium: the game cannot be reached, and the browser
  is busy.
- **Fix (OT3-2440, page only):** one reload per page, four in ten minutes. Then the panel stays, says how often the
  card was lost and what helps, and waits for its Reload button.
- **Proof:** `server/test/gpuladder.test.ts` (failed first), `gpu-lost-reload.test.ts`.
