# 422: a dropped openmw.data ends the boot at once, and a fatal panel can be reloaded away

- **Where:** `play/index.html`: `fatalOverlay`, the `unhandledrejection` handler, the fetch wrapper.
- **What, two halves of one handler:**
  1. A wasm file or a package cut off while downloading gets one quiet reload before any panel. A
     package whose request never got through (emscripten's "Network Error: <url>") did not: straight
     to "Could not download the game".
  2. A fatal panel before the engine starts cancels every running download (`window.stop()`). Each
     cancelled download still rejects, and the page took that for a dropped connection: an error line
     each, and for a bare "Failed to fetch"/"NetworkError" (the wasm) the quiet reload, which takes the
     panel off the screen after 1.5 s.
- **Live:** `Network Error: e/<hash>/openmw.data` x6 and `openmw-demo.data` x4, all from one Firefox
  browser on a machine short of memory: the "Not enough memory to start the game" panel had cancelled
  them. The panel stayed there (the first panel wins). No download failed on its own in nine days, and
  the reloaded-away panel was not seen live: the test shows it.
- **What the player sees:** (1) one lost request at boot and a panel with a Reload button, where a
  second try would have worked; (2) at worst, the reason the game cannot start flashing by before the
  page starts over.
- **Reproduce:** `server/test/clientpageerrors.test.ts` runs the page's own handlers.
- **Who:** a player on a poor connection, or one whose browser cannot start the game. **Severity:** low.
- **Fix:** the package takes the same one reload per two minutes, then its own panel; downloads that
  drop together wait for the one reload. An HTTP status (404, 503) still goes straight to the panel. A
  fatal panel marks the page as stopped: cancelled downloads after it are neither logged nor retried.
  The server files a package's first drop as a warning, like the others.
- **Proof:** `clientpageerrors.test.ts`: 3 of the finding's 5 tests failed first. Not run in a browser.
  Page and server only: no engine rebake. OT3-1829.
