# 1393: one engine worker did not come up, and the start stood still at "100%" for ever

- **Where:** `play/index.html` (the start of the engine), emscripten's worker pool in `openmw.js`.
- **What:** the engine makes its eight workers as soon as `openmw.js` runs and waits for all of them, without a limit.
  Chromium sometimes cancels the script request of a new worker (`net::ERR_ABORTED`, about 0.6 s into the page). The
  engine listens for errors only from the moment it sends the compiled module, up to 18 s later: nobody hears it,
  nothing is logged, and the start waits for ever.
- **What the player sees:** "Loading the game data from this device, 184 MB, 100%", with the tips changing, until they
  give up and reload.
- **Evidence** (Chromium 159; all files on this machine, over a line of 40 Mbit/s): the real game, 1 of 31 starts, with
  the error of the worker at 13.7 s and the module sent at 31.5 s. A small page with the same requests: 3 of 150 over
  HTTP/1.1; also over HTTP/2, with and without the engine's permanent caching, and there up to all eight at once.
  It seems to need a page with workers just before it (a reload): with an empty page in between 0 of 200, and with the
  old page's workers ended first 0 of 300. Why Chromium cancels the request is not known. Firefox 162 on Linux: 0 of 150.
- **Live:** not to be seen there: the page logged nothing. One case in Firefox looks like it (OT3-2550), unproven.
- **Who:** everybody, above all after a reload on a slow line. **Severity:** high when it happens.
- **Fix (OT3-2550), page only:**
  1. A worker whose script fails is made again at once (three tries), in the same start: the engine goes on waiting for
     the old one, and the new one answers in its place. One that says nothing is replaced after 25 s without any progress.
  2. Whatever the cause: when nothing moves for 45 s (workers), 240 s (files), 420 s (compiling) or 600 s (download), the
     page says "Starting again" and reloads, once in ten minutes, with everything downloaded kept. The second time it
     says so and offers the button.
  3. Only time in which the page itself had its turns counts: not a hidden tab, a sleeping laptop or a machine at its
     limit. Not while the player is to choose a folder, nor while the same game is open in another tab ([1080](1080-second-single-player-tab-waits-silently.md) waits there
     and says so: with the first version of this watch that page reloaded itself after 240 s in sight, and the second time
     said the game did not finish starting).
  4. The live log: `[boot] worker replaced why=error ...` and `[boot] stuck stage=workers act=again secs=45 workers=7/8
     ... waiting=...`, counted in `opentes3_client_boot_stuck_total{stage,act}`. No names, no addresses.
- **Not covered:** a page whose main thread itself hangs (it cannot see that), and what comes after the engine has
  started (the join has its own limits). `?bootwatch=0` switches the watch off for a comparison.
- **Proof:** `bootwatch1393.test.ts` (failed before). In Chromium with the real game and faults made by the server: two worker
  requests refused: both replaced after 1 s, joined the world; one never answered: replaced after 25 s of standstill,
  joined; all refused: started again once, then the panel with the button. A quarter of one core and 40 Mbit/s: 421 s to
  the engine's start, the watch did nothing. The browser's own cancellation has not been caught with the watch on. The last beat of s2147 plays a dead worker (not run yet). Page, and the server for the counter: no engine rebake.
