# 607: the screen can go dark in the middle of play

- **Where:** `play/index.html` (`WAKELOCK`).
- **What:** nothing asked the system to keep the display on. With no key or mouse input for the system's
  own time (a controller, a long conversation, watching a friend, a rest), the screen dims and locks while
  the world goes on; the tab then counts as hidden.
- **Severity:** low. Who is hit depends on the system's settings and on whether it counts a controller as
  activity; that was not measured.
- **Root cause:** on a desktop SDL turns the screen saver off when it starts (`SDL_VideoInit`,
  `SDL_DisableScreenSaver`); its emscripten backend has no such call, and the page did not do it either.
- **Fix (OT3-1981, page only):** while the game runs in a tab that shows, the page holds a screen wake lock.
  It is given back when the game ends, taken again when the tab shows again, and a refusal (low battery) is
  asked again once a minute. Nothing is shown.
- **Proof:** `server/test/screenawake.test.ts` (fails without the block). The block, run in Chromium 159 and
  Firefox 162, gets the lock without a click first, and Chromium gives it back at the end.
