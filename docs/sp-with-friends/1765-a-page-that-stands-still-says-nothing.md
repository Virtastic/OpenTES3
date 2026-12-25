# 1765: a page that stood still for good left nothing in the log

- **Where:** `play/index.html` (STILL), `play/streamfs.js` (`still`, `frame`, `look`).
- **What:** everything the page says about a stop it says afterwards. One that never comes back, or that the player closes first, was
  seen by nobody ([1510](1510-page-stood-still-near-ald-daedroth.md) had to be pieced together). Known from [1514](1514-stopped-file-worker-costs-four-seconds-a-piece.md).
- **Who:** nobody sees anything of this: it is for us. **Severity:** low.
- **Fix (page):** the worker that reads the files goes on while the page stands still. When a page somebody looks at has finished no frame for
  15 s it posts one line, once in the page's life, under the random session name the page's other lines have:
  `[freeze] warn: nothing drawn for 15 s page=held read=0 retries=0 frames=65 cells=3 online=1 renderer=webgpu tier=low engine=...`
- **Not said:** before the first frame, behind the loading picture, on an error panel, in a hidden or parked tab, while the browser asks whether to
  leave, after the computer slept, with `?clientlog=0`. Nothing on the screen; no name, place or account in the line.
- **It cannot tell:** what the page was doing (only whether it waited for a file), or whether it went on later: for that see the `long=` of the
  next `[telemetry]` line of the same session. With the line down it is lost.
- **Proof:** `server/test/still1765.test.ts`, both halves on a simulated clock. Not run in a browser.
