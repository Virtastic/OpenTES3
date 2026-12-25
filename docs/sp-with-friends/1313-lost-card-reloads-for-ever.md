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
- **Seen with the engine** (hotfix 13's, with this page, Chromium 159, Intel Arc, computer under load, single player in
  Seyda Neen, the GPU process really crashed): the loss was told after about 1 s, the panel stood until the reload, the
  new page chose WebGPU 4.4 s after the crash and had drawn 300 frames after 44 s, with one reload. With four
  reloads already counted the page stayed on the panel and said so. A refused pipeline 41 s after that crash was WebGL2,
  as finding 1311 has it for two faults within half an hour.
