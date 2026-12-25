# 1086: single player lost everything since the last save when the browser took the graphics card away

- **Where:** `play/index.html` (the three reloads after a lost WebGL context or WebGPU device),
  `openmw/apps/openmw/mwstate/statemanagerimp.cpp` (new `rescueSave`), `engine.cpp` (export `omw_rescue_save`).
- **What:** a driver reset, a hung GPU or a laptop that slept takes the page's graphics card away. The page then says
  "The browser lost the graphics card for a moment. Your game is safe. Reloading…" and reloads. Online that is true: the
  server keeps the character. In single player the reload goes back to the last save.
- **How to reproduce:** start the free demo, play without saving, run `WEBGL_lose_context.loseContext()` on the canvas.
- **Who:** single players. Live, in 400 hours: 4 single-player sessions lost their GPU this way, one of them after 4 hours
  27 minutes of play (`DXGI_ERROR_DEVICE_HUNG`). Whether that player had saved is not in the log.
- **Severity:** high for those it hits.
- **Root cause:** the message and the reload were written for the online game. The engine itself is whole at that moment; only
  its drawing is gone.
- **Fix (OT3-1859, engine and page):** before the reload the page has the engine write an "Autosave", under the rules of the
  save before a rest (a game is running, character creation is over, no window but the menu is open) and never for a dead
  character. It draws nothing: no picture for the save, no loading screen. The panel says "Your game was saved as
  “Autosave”.", or "The game goes back to your last save." when none could be made. Online nothing changes.
- **Proof:** `server/test/sprescuesave.test.ts` (failed first). In headless Chromium 159 with the engine of 2e333f582: before
  the fix no save was left after the reload; and that engine, whose WebGL context had been taken away, still wrote a
  complete quicksave to the browser's store, so the way is open. The new export itself needs a bake: s2077, unrun. A real
  lost WebGPU device was not tried.
- **Left:** with the inventory, a conversation or a shop open no save is made, as for F5.
