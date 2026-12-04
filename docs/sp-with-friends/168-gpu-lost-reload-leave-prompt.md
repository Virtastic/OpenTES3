# 168: after a lost GPU the page's own reload met its "Leave site?" guard

- **Where:** `play/index.html`, the `webglcontextlost` handler and `omwWebGpuFail` (WebGPU device
  lost, GPU errors, start refused).
- **What:** a lost GPU (driver reset, or a phone or laptop short of memory) shows "Graphics context
  lost ... Reloading…" and calls `location.reload()` 2.5 s later. The unsaved-progress
  `beforeunload` guard is armed whenever the engine runs, and neither path set
  `__omwAllowLeave`, so the browser asked "Reload site? Changes you made may not be saved" over the
  overlay. Cancel (or "Stay", the natural answer to "may not be saved") left the player on a dead
  canvas behind a fatal overlay, with nothing more to click. The reload also did not wait for the
  IndexedDB save flush it had started (the quit path waits since OT3-999).
- **Reproduce:** play (any click gives the page user activation), then lose the context
  (`WEBGL_lose_context.loseContext()` in the console, or a GPU reset): the browser's leave prompt
  appears.
- **Who:** single player and multiplayer alike, most likely on low-memory phones and laptops.
- **Severity:** low-medium (rare trigger, but a dead end when it happens).
- **Root cause:** a page-initiated reload not marked as deliberate, unlike every other one
  (quit, renderer switch, wait overlay).
- **Fix:** `window.__omwGpuReload` (block `GPURELOAD`): sets `__omwAllowLeave`, waits up to 5 s for
  `__omwSyncIdle`, then reloads. Both GPU-lost paths use it.
- **Proof:** `server/test/gpu-lost-reload.test.ts` (3 pass); `renderer-select` and `webgpu-harness`
  still pass (35/35 together). Needs an engine rebake (the page ships in the engine image).

Also read this pass (browser half of the goal), no defect: hidden tab (server `vis:` keeps the
client idle-not-gone, busy.ts bounds it, the frame pump takes over from rAF); a reload or back
mid-barter (finding 040 settles it), mid-trade (OT3-953 suspends it), mid-dialogue (dialogue locks
released on disconnect); chat and page dialogs take focus only on the player's own action.
