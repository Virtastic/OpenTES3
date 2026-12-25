# 1517: menus kept the size of the old screen after a move to a screen with the same pixels and another scaling

- **Where:** `play/index.html` (the resize handler), `openmw/apps/openmw/engine.cpp` (`omw_set_resolution`).
- **What:** the engine draws menus and HUD larger by the number of drawn pixels per CSS pixel, and works that
  number out only when it is told of a new size. The page told it nothing when the drawn size stayed the same.
  It stays the same, although the number changes, in three cases: full screen on a laptop at 150 % and then on
  a 100 % monitor of the same resolution; two sizes that are both cut to the 4 million pixel budget (a 4K
  screen at 200 % and at 100 %); and a browser zoom.
- **What the player sees:** every window and the HUD one and a half times too large, or a third too small,
  until the page is reloaded.
- **Reproduce:** Chromium, `Emulation.setDeviceMetricsOverride` 1280x720 at 1.5, then 1920x1080 at 1.
- **Who:** laptops with a second monitor, players who zoom. **Severity:** medium.
- **How found:** by reading what a resize does; not seen live, not run in a browser.
- **Fix (OT3-2768, page and engine):** the page passes the size on when the number of pixels per CSS pixel
  changed. The engine, asked for the size it has, queues the "size changed" event itself: SDL sends none
  then. A page with an engine from before this does no harm, but the menus stay as they were. A browser zoom
  now changes the menus at once, as a reload with that zoom always did.
- **Proof:** `server/test/guiscale1517.test.ts` (the page's own handler; failed first), syntax gate on `engine.cpp`.
