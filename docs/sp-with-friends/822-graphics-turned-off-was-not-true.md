# 822: "Graphics are turned off in this browser", when the browser only needed a moment

- **Where:** `play/index.html` (the WebGL 2 check before the engine download; `GLWAIT`).
- **What:** the page asks for a WebGL 2 context once and ends on a panel when it gets none. The panel tells the player
  to change browser settings, update the driver and restart the browser. A refusal can be over seconds later: the
  GPU process is starting again after a crash, or Chromium holds every 3D context back from a site whose GPU was
  lost twice within 2 minutes. That second case is the reload onto WebGL2 after a second lost WebGPU device
  (OT3-1823), so the last resort itself could end there.
- **Who:** live 2026-12-10 to 12-22, 4 refusals in 1017 sessions. Two came from one address whose browser started the
  game on WebGPU about 30 s later. Why it was refused there is not known. No live session has yet lost its GPU
  twice.
- **Severity:** medium: rare, and the player has to find out alone that the panel is wrong.
- **Fix (OT3-2096, page only):** the panel asks again every 2 s for 5 minutes and reloads when WebGL 2 is there (at most
  3 times in 10 minutes, so a browser that refuses at every start is not reloaded for ever). Soon after a lost GPU
  the panel says that instead, with "Try again": Chromium lifts its block when the player loads the page.
- **Proof:** `server/test/webgpu-nogl.test.ts` (failed first). The block itself was read in Chromium's source
  (`gpu_data_manager_impl_private.cc`), not provoked.
- **Later (finding 1675):** provoked in Chromium 159: "Try again" does not lift the block, only the browser's own reload (F5) does.
