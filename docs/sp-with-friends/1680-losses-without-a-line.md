# 1680: losses that left no count in the live log

- **Where:** `play/index.html`, `omwMissingNew` (the `[miss]` line of finding 1353).
- **What:** the line that is to tell us on 26 December whether textures and meshes load did not count:
  1. a thing that waits for its shader and is not drawn meanwhile. New with the release (OT3-1789). The engine publishes the number, the
     page did not use it. A shader that never came would have left no line in single player;
  2. a thing the engine could not make at all ("failed to render"), and a cell whose things could not be read for the distance;
  3. ground that could not be read or came out black;
  4. how long it lasted, and whether it was made good;
  5. what happened after the last line: at most 1, 10 and 60 minutes. Most sessions end between two of them.
- **Who:** nobody sees it. It decides what we can know. **Severity:** medium, for the release.
- **Fix (OT3-2979, page only):** 2 counts as `mesh`; new at the end of the line: `land=`, `run=` and `wait=` (the longest stretch in
  seconds without a texture or shader, and waiting for a shader), `now=` (0: made good). One more line on leaving the page, `end=1`.
  Nothing on the screen, no names.
- **Proof:** `server/test/missline.test.ts`, three tests for this. **Not run** in a browser.
- **How to read it:** `docs/graphics-overhaul/missing-textures-checklist.md` section 1. What still leaves no line: section 4.
