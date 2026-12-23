# 1664: the game's reads waited while the disk confirmed each piece that was being stored

- **Where:** `play/streamfs.js`, the file worker: `opfsPut`, now with `settle` and `settleFile`. Page only.
- **What:** one worker reads files for the game and stores what is fetched ahead. After every stored piece of 2 MB it made the
  disk confirm the data and then the flag that says "this piece is here" (two flushes). It can do nothing else meanwhile, and the
  game stands still in a read until the worker answers. Files are fetched ahead when a border is near, which is when the game reads.
- **Who:** everybody in a place whose files are not all on the device yet, worse on a slow or busy disk. **Severity:** high. The live
  build has it.
- **Measured** in Chromium, bare worker, a busy machine with an NVMe disk; reads of 512 KB from the device, three rounds:

| | p50 | p90 | longest |
|---|---|---|---|
| reads alone | 1.6 ms | 3 to 5 ms | 16 ms |
| while pieces are stored, before | 1.9 to 2.5 ms | 21 to 39 ms | 188 to 820 ms |
| while pieces are stored, no flush after each | 1.5 to 1.7 ms | 4 to 5 ms | 19 ms |

- **Fix (OT3-2896):** a piece can be read as soon as it is written. In play its flag waits: once nothing was read for 2 s and nothing
  stored for 10 s, the data is flushed once and all flags are written after it. Without such a pause for 2 minutes it is done at the
  next 2 s without a read. A page that goes away does it before it closes the files. (Its worker did not live long enough for that: [1543](1543-a-closed-game-forgot-what-it-had-stored.md).) `?storeflush=1` = as before.
- **Why 10 s:** one flush for 20 pieces cost 190 to 410 ms straight away, and 0.2 to 28 ms after 10 or 20 s, 2 to 89 ms after 36 or 45 s: the
  system writes by itself meanwhile. The 2 minute rule can still meet a fresh piece and take longer; that is rare and at a quiet moment.
- **What it costs:** a browser that is killed in play (not closed) downloads again what it stored in the last seconds to minutes. Never wrong
  bytes: the flag still comes after the data. Behind the loading screen each piece is confirmed at once, as before.
- **Proof:** `server/test/storeflush1664.test.ts`, the real worker with a disk that takes 100 ms to confirm. Not run in the game.
- **How far it explains the live log:** reads in windows with a cell change took 36 ms on average there, against 12 ms (median) of
  a plain read from the device. This fits, but the log cannot tell a flush from a slow line.
