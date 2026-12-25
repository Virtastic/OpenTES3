# 603: the mouse's look speed follows the antialiasing setting and the window's size

- **Where:** `openmw/components/sdlutil/sdlinputwrapper.cpp` (`_packageMouseMotion`).
- **What:** the same movement of the hand turns the view 1.63 times as far with 2x antialiasing at
  1080p as without. On a 4K monitor at 100%, full screen turns it at 0.69 of a small window's speed.
  The Sensitivity slider then has to be set again.
- **Severity:** medium: it hits whoever changes a graphics option or goes full screen on a big monitor.
- **Root cause:** SDL's emscripten backend multiplies every pointer-lock delta by canvas pixels per CSS
  pixel. On the web the canvas is sized by the page's pixel budget (4 million) and the antialiasing
  factor; a desktop window's mouse deltas know nothing of either.
- **Fix (OT3-1927, engine):** `webrelativemotion.hpp` takes the factor out again, so a delta counts in
  the screen's own pixels. The part below one pixel is kept for the next event: a slow hand still turns.
- **What changes for players:** nothing on a screen up to 4 million pixels without antialiasing. With
  antialiasing the view turns slower than in the build before, on a screen past the budget faster (a
  MacBook at 200%: 8%; 4K full screen: 44%).
- **Proof:** `server/test/lookspeed.test.ts` compiles the header and runs it on SDL's arithmetic with
  the page's own `omwRenderSize`, for seven screens; without the correction 3000 counts turn 4885 at
  1080p with antialiasing. Not yet run in a browser: it needs a rebake.
