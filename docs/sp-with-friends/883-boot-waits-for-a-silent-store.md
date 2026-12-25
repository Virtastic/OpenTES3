# 883: the boot waited three minutes for one stored file the browser never answered for

- **Where:** `play/streamfs.js`: the worker's `opfsFile()` (the chunk store in the browser's file system, OPFS).
- **What:** opening a file of the store asks the browser, and Chrome sometimes never answers. The game's own
  reads had a deadline for that (OT3-683). The boot's download, the cell prefetch and the background warm-up had
  none, so one unanswered open held them for good.
- **What the player sees:** the loading screen stands on "Downloading the game data" for three minutes (the
  boot's cap) with everything there and nothing running. In play: from the first unanswered open on, no cell is
  fetched ahead for the rest of the session, so every new area stutters.
- **Evidence:** the harness, build 0bc4bf81, 2026-12-22: 4 of 12 retail boots joined after 197 to 208 s, the
  others after 19 to 57 s. Looked at in the hung page: all 110 files of the boot asked for within 2 s, the last
  one with its data file made and its flag file not, no request on the network, every thread asleep. Why Chrome
  does not answer is not known; one client alone meets it too.
- **Live:** 292 boots in 216 h, the longest 71 s from engine start to first frame: nobody who got in was hit.
  Somebody who gave up within the three minutes would not be in that figure.
- **Reproduce:** `server/test/streamfs-store-silent.test.ts` (the real worker source, a store that does not answer).
- **Who:** everyone on a browser with the file store. **Severity:** high when it happens.
- **Fix:** the deadline is where the file is opened, so every caller has it: after 3 s it goes on without the
  store for that file (the network, then the Cache API), at once from then on, and an answer that comes later is
  used.
- **Proof:** three of the four cases failed first (the download never ended, the prefetch never ended). Page only:
  no engine rebake. OT3-2223. In a run: no join of about 200 s any more.

**Game proof:** s2147 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium against a real server without a sim peer,
with the engine of e737b7183: with one stored file unanswered the start took 41 s and 72 s. On the page from before the fix the same steps fail under this number. (224 s)
