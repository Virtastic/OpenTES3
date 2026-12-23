# 1514: a file worker that stops in the middle of the game cost 4 s for every piece read after it

- **Where:** `play/streamfs.js` `fetchChunkSync`, `pageRead`.
- **What the player sees:** the picture stands still for 4 s again and again, once for every piece of a file that is not in memory yet.
- **Who:** a page whose worker for the game's files died or hangs after it had come up. **Severity:** medium. **Not seen**: found by
  reading every wait of the page. Eighteen such pieces are as long as the 73 s of [1510](1510-page-stood-still-near-ald-daedroth.md), but
  nothing in its log says that this was it.
- **Root cause:** the page waits 4 s for a worker that has stopped counting and then reads the piece by itself (findings 1340, 683). It
  remembered that only for a worker that had never come up (1343), so the next piece waited its 4 s again.
- **Fix (OT3-2737, page):** a worker found stopped is not waited for again until it counts again; it does so as soon as it picks up what it
  was asked. Reading by itself, the page starts no new attempt after 70 s, the time a read by the worker may take.
- **A slow line sees no change:** the worker counts twice a second while it waits for the line, and is not stopped (`streamfs-bites.test.ts`, 9 s).
- **Proof:** `streamfs-workerstart.test.ts`: both checks fail on the old code; 65 checks of the other readers pass. Not run in a browser.

## Every wait of the page's main thread (read)

| wait | bound |
|---|---|
| a piece of a file from the worker | 70 s, 4 s when the worker is stopped (now once) |
| a piece the page reads by itself (synchronous request) | **none of ours**: a browser allows no time limit on it. It ends when the browser gives the connection up. Only when the worker is dead |
| the physics thread, once a frame (`waitForWorkers`), and at a new cell | none; it ends with the step. A crashed thread ends the wait (see below) |
| locks shared with the navmesh thread and with the log | none; held for short work only |
| WebGPU: pictures and times read back (`mapAsync`) | never waited for; a lost device answers with an error, which gives the place back |
| WebGL2: `glReadPixels`, shader status | the browser's own watch over its GPU process |
| WebGL2: sun queries | asked only once the answer is there |
| data loading, work queue, Lua worker, navmesh `wait`, sound thread | not on the web: done at once or skipped (`#ifdef __EMSCRIPTEN__`) |

- While the page waits for a thread, emscripten goes on serving what threads ask of the page, and leaves the wait when a thread has crashed
  (`emscripten_futex_wait.c`, `emscripten_yield.c`, read on emscripten's main branch, not in the 6.0.1 we build with). So a thread that
  writes to the log cannot lock the page up.
- **No bound proposed for the physics thread:** the page cannot go on while the thread still writes to the same bodies.
- **Proposed, not made:** the file worker lives while the page stands still. It could post one line to `/clientlog` when a visible page has not
  finished a frame for 15 s (which file, how long), and one when it goes on. Today a page that never comes back leaves nothing.
