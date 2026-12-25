# 2165: the first place of a page asks for sixteen files at once, whatever the line (not built)

- **Where:** `play/streamfs.js`, `may` in `nearFiles` (the worker). **Ticket:** OT3-3280 (Backlog). Belongs to [2074](2074-a-house-entered-before-its-files.md), which is not in the live build.
- **What it is:** how much may be on the line at once goes by its measured speed, 250 ms of it. Until something has been measured (after 1 s of data) the speed is 0, and so only the sixteen lanes hold it back.
  On a slow line the first file then comes with the last: on a simulated line, 40 files of 200 kB at 1 Mbit/s, the first read stood 22.3 s and all came in pieces of 2 MB after all.
- **Why nothing was built (2026-12-23): no real place shows it.** Seyda Neen, Balmora and Vivec at 1, 2 and 5 Mbit/s take the same with and without a limit (within 0.4 s of 48 to 320 s); the longest read is
  sometimes shorter (Balmora, 2 Mbit/s: 7.5 to 5.9 s), sometimes longer (Vivec, 2 Mbit/s: 4.9 to 5.4 s). A real run is 50 kB on average, so sixteen are less than 1 MB, and none runs out of its 20 s.
- **What a limit costs a fast line far from the server** (simulated, all of a first place, 200 ms to the server):

| line, place | as it is | half a MB until the speed is known | half a MB and as much more as has come |
|---|---|---|---|
| 100 Mbit/s, 8 MB | 1.42 s | 2.54 s | 1.15 s |
| 100 Mbit/s, 22 MB | 4.07 s | 7.34 s | 2.98 s |
| 300 Mbit/s, 8 MB | 0.81 s | 2.32 s | 1.05 s |
| 300 Mbit/s, 22 MB | 2.18 s | 4.84 s | 2.28 s |

- **For later:** the limit after the measurement, 250 ms of the line, is itself too little for a player more than 250 ms away. With the time to the first byte added to it, and the third column's start, 22 MB at
  25 Mbit/s and 300 ms came in 9.0 s instead of 15.0, at 100 Mbit/s in 4.5 instead of 6.2; 8 MB at 300 Mbit/s and 200 ms stayed slower (1.05 for 0.81 s). Simulated only.
