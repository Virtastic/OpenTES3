# 1547: a file worker that stopped in the middle of the game left everybody without a voice

- **Where:** `play/streamfs.js` `soon`, `arrived`. Page only.
- **What:** voices play when their file is here, and people are shown when their files are. If the worker that fetches them dies, a voice stays "on its way" for
  the rest of the session and is never heard; each person who comes into view is held back for the full 6 s, the way home behind the loading screen for 12 s. The game's own reads had been
  mended for that case ([1514](1514-stopped-file-worker-costs-four-seconds-a-piece.md)), these two had not.
- **Who:** a page whose worker died after it had come up. **Severity:** low. **Not seen**, found by reading.
- **Fix (OT3-2944):** a worker that a read has found stopped, and that has not counted since, is not waited for: the page reads the voice itself, the person is shown.
  When it counts again it is used again.
- **Left:** what was being fetched ahead is not asked for again after such a stop. The page then reads each piece when the game needs it.
- **Proof:** `streamfs-workerstart.test.ts` ("1547"), red before. Not run in a browser.
