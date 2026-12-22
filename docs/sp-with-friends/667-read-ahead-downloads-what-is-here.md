# 667: the read-ahead downloaded again what was already on the device, and the game waited for it

- **Where:** `play/streamfs.js`: the worker's sequential read-ahead, `chunkFetch`, `readChunk`.
- **What:** a file read piece after piece (a song, an archive's directory) has its next 2 MB piece fetched
  ahead. The read-ahead looked for that piece in the Cache API only. The chunk store has since become a file
  (OPFS), so a piece on the device was not found and was downloaded again. The game's read of it then waited
  up to 3 s for that download before it looked in the store.
- **What the player sees:** hitches of up to 3 s on a slow line while music or a large file is read, for data
  the device already has, and downloads that never stop.
- **Live:** not separable in the log: a slow read does not say what it waited for.
- **Reproduce:** `server/test/streamfs-readahead.test.ts` (the real worker source on a simulated line).
- **Who:** everyone whose browser has the file store. **Severity:** medium.
- **Fix:** the read-ahead asks the file store first and puts its piece there. Every fetch of a stored piece now
  goes through one place, so two readers of the same piece share one download: the game's read takes over a
  read-ahead or a prefetch that is under way, and the time it waited counts against its own limit.
- **Proof:** two of the three cases failed first. Page only: no engine rebake. OT3-2020. Ship it with 668: on a
  slow line this alone makes the game wait longer for the prefetch.
