# 2166: on a slow line nothing that was fetched ahead arrived while people came into view

- **Where:** `play/streamfs.js`, `keep` in `rangeFetch` (the worker). Page only. **Ticket:** OT3-3281. Belongs to [2074](2074-a-house-entered-before-its-files.md), which is not in the live build; so neither is this.
- **What the player sees:** a house or a town whose door or trip was near for a while still loads as if nothing had been fetched ahead.
- **Who:** players on a line of 5 Mbit/s or less, where others or NPCs keep coming into view, or the game keeps reading. **Severity:** medium.
- **Cause:** what is fetched ahead gives way to a read of the game and to whoever comes into view. A piece of 2 MB keeps what it has received and goes on from there (finding 668). The exact bytes of a place did
  not: each time they began again at their first byte. A run of 250 kB takes 1 to 3 s at 2 Mbit/s, so with somebody new every 2 s none was ever through, and the line carried the same bytes again and again.
- **Fix (OT3-3281):** a run keeps its own part. Its room in memory is counted from the moment it is put in line, so nothing more is held; the part is let go when the run is over. Parts of two versions of a file
  are never put together: the check of finding 668 is the same one.
- **Off:** with 2074 (`?exact=0`, the file `exact-off`).

The worker's own code on a simulated line: 20 files of 250 kB (5 MB) fetched ahead, somebody new in view 30 times:

| line | every | | here after the 30th | thrown away |
|---|---|---|---|---|
| 2 Mbit/s | 2 s | before | 0 of 20 | 11.8 MB |
| | | after | 20 | 0 |
| 5 Mbit/s | 1 s | before | 0 of 20 | 14.7 MB |
| | | after | 20 | 0 |
| 1 Mbit/s | 2 s | before | 0 of 20 | 5.9 MB |
| | | after | 20 | 0 |

At 25 Mbit/s all 20 arrived before too.

- **Proof:** `server/test/nearslow2166.test.ts` (two lines; both fail on the old code, and the bytes put together are checked). Simulated only: not run in a browser, not played.
- **Found by:** reading 2133 and 2137 for a slow line.
