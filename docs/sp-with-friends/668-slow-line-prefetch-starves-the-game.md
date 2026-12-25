# 668: on a slow line the prefetch starved the game's own read until it failed

- **Where:** `play/streamfs.js`: `rangeFetch`, `room`, the lanes of `prefetchFiles` and `preload`.
- **What:** the cell being loaded is fetched four pieces at a time beside the game's own read. Below about
  3 Mbit/s that is more than the line completes in the time each request has. The four ran out of their 20 s,
  the game's read ran out of its 48 s and failed, and everything that had arrived was thrown away: a piece cut
  off started again from its first byte. The boot's four lanes did the same.
- **What the player sees:** on a slow line, a loading screen of most of a minute that ends with a model or a
  texture missing for that load, and a boot whose download makes no progress.
- **Live:** no failed read in 13 days, so nobody was seen to hit the worst case after the boot.
- **Simulated** (the real worker source, 12 pieces of 2 MB; the time blocked in all, and in the first read):

  | line | before | after |
  |---|---|---|
  | 1 Mbit/s | 243 s, first read failed at 48 s | 202 s, 17 s |
  | 2 Mbit/s | 149 s, 40 s | 101 s, 8 s |
  | 5 Mbit/s | 44 s, 17 s | 41 s, 3 s |
  | 20 Mbit/s | 11 s, 4 s | 10 s, 3 s |

  The boot's preload on 1 Mbit/s: 0 of 12 pieces arrived before, 12 of 12 now.
- **Who:** players on a slow or shared line. **Severity:** high for them.
- **Fix:** the worker measures the line's speed over all its requests. It fetches beside the game's read only as
  many pieces as the line carries in 6 s, four at most, and none below about 3 Mbit/s. What arrived before a request
  was cut off is kept, and the next one asks for the rest; an answer that starts elsewhere is not joined on.
- **Second part:** a piece the prefetch could not get was never named again in that session, so it was a blocking
  read later; it may now be named again. The cells around the player waited in the queue behind the whole area of
  a door they had passed (up to 84 cells); they now go first. `server/test/streamfs-area-prefetch.test.ts`.
- **Proof:** `server/test/streamfs-slow-line.test.ts` and a case in `wasm-build/streamfs-retry.test.mjs`; the slow
  cases failed first. Not run in a browser or on a real line. Page only: no engine rebake. OT3-2021.
