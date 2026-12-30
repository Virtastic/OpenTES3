# 2165: the first place of a page asks for sixteen files at once, whatever the line (a mend is built, off)

- **Where:** `play/streamfs.js`, `may` in `nearFiles` (the worker). **Ticket:** OT3-3280. Belongs to [2074](2074-a-house-entered-before-its-files.md), which is not in the live build.
- **What it is:** how much may be on the line at once goes by its measured speed, 250 ms of it. Until something has been measured (after 1 s of data) the speed is 0, and so only the sixteen lanes hold it back.
  On a slow line the first file then comes with the last: on a simulated line, 40 files of 200 kB at 1 Mbit/s, the first read stood 22.3 s and all came in pieces of 2 MB after all.
- **Why no limit was built (2026-12-23): no real place shows it.** Seyda Neen, Balmora and Vivec at 1, 2 and 5 Mbit/s take the same with and without a limit (within 0.4 s of 48 to 320 s); the longest read is
  sometimes shorter (Balmora, 2 Mbit/s: 7.5 to 5.9 s), sometimes longer (Vivec, 2 Mbit/s: 4.9 to 5.4 s). A real run is 50 kB on average, so sixteen are less than 1 MB, and none runs out of its 20 s.
- **What such a limit costs a fast line far from the server** (simulated, all of a first place, 200 ms to the server):

| line, place | as it is | half a MB until the speed is known | half a MB and as much more as has come |
|---|---|---|---|
| 100 Mbit/s, 8 MB | 1.42 s | 2.54 s | 1.15 s |
| 100 Mbit/s, 22 MB | 4.07 s | 7.34 s | 2.98 s |
| 300 Mbit/s, 8 MB | 0.81 s | 2.32 s | 1.05 s |
| 300 Mbit/s, 22 MB | 2.18 s | 4.84 s | 2.28 s |

- **What is built (24 December), off, `?nearcut=1`:** no limit at the start. The sixteen begin as they do today. Once the line was measured twice (about two seconds), and what is under way needs 6 s or more at the speed of the last
  second, only the oldest half a megabyte goes on; the others are cut off, keep what they have, and follow. A file the game asks for goes on at once. Once three
  failed in a row the waiting ones are given up, like those that had not begun, and come in pieces: on a dead line each would have had its own 20 s. On a quicker line it does nothing: on the simulated line at 5 to 300 Mbit/s every request and
  every wait must be the same with and without it (`nearslow2165.test.ts`, not run). By reckoning the first read on that line then stands about 12 s at 1 Mbit/s (22.3) and 6 s at 2 Mbit/s (12.9), and no file comes in a piece of 2 MB.
- **What speaks against switching it on:** the three towns measured above would hardly ever reach the 6 s. It can only help a place with many big textures (the dearest house needs 11 MB) at 2 Mbit/s and less. Requests that are cut off waste what is already on
  its way to the player; how much is not known, the simulated line has no such loss. To decide: the dearest houses at 1 and 2 Mbit/s in a browser, the longest read and the whole place, with and without. No gain there: take it out again.
- **For later:** the limit after the measurement, 250 ms of the line, is itself too little for a player more than 250 ms away. With the time to the first byte added to it, and the third column's start, 22 MB at
  25 Mbit/s and 300 ms came in 9.0 s instead of 15.0, at 100 Mbit/s in 4.5 instead of 6.2; 8 MB at 300 Mbit/s and 200 ms stayed slower (1.05 for 0.81 s). Simulated only.
