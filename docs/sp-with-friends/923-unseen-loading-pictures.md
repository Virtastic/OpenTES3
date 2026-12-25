# 923: every join waited for a painting that nobody could see

- **Where:** `mwgui/loadingscreen.cpp` (`changeWallpaper`), `play/index.html` (the fetch after the boot).
- **What:** with no game running yet the engine picks one of Morrowind's 11 loading pictures, 3 MB each, reads it with
  the game stopped, and picks another every 5 s. In the browser a load is one call: nothing drawn during it reaches
  the screen, and the page has its own loading screen over it. The page also fetched all 33 MB after each first boot.
- **Live** (216 h to 2026-12-22): 36 slow reads in 14 of 38 sessions, 54.8 s in all, worst 7.7 s; one joining player
  waited 13.9 s for two pictures.
- **Who:** everyone on a first visit, most on a slow line. **Severity:** medium.
- **Fix (OT3-1231):** the browser build reads no picture, and the page fetches none. A desktop build is unchanged.
- **The one place it can show:** a single-player load from the main menu keeps the engine's screen up for at most 3 s
  while WebGPU prepares its pipelines. That is plain now, without a painting.
- **Proof:** `unseensplash.test.ts`, by reading the source. Live, `[sfs] slow read Splash_` goes to zero. **Engine
  rebake;** the page alone saves the 33 MB, but must then not go out before the engine.
