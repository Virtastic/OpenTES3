# 1215: the game stands still for 2 MB when it needs 11 KB

**Status:** fixed on the branch (page only, no engine rebake), not run in the game yet. OT3-2209.

- **Where:** every read of a hosted file that is neither in memory nor on the device: `fetchChunkSync` in `play/streamfs.js`.
- **What a player sees:** a freeze when something new comes into view, longer on a slower line.
- **Who:** everybody, most on a first visit. **Severity:** high. Live, 75% of the 5 s windows with a frame of 0.2 s or more had a
  blocked file read.

## Cause

Files are fetched and stored in pieces of 2 MB, and the game waited for the whole piece. Half of all files are under 11 KB.

## Fix

- **The needed bytes come first.** The worker asks for the piece from the needed byte to its end, then for its front. The game goes
  on as soon as its own bytes are in. The piece is stored when it is whole, as before.
- **The rest gives way** at once when the game waits for something else, and goes on where it stopped.
- **`?bites=0`** gives the old reader back.

The old way of reading is still there and unchanged. It is used for a walk through a file from piece to piece, for a file of another
origin, while two pieces are unfinished, when a bite fails, and for a minute after three failures in a row.

## What must not happen, and what prevents it

| risk | what prevents it |
|---|---|
| two versions of a file in one piece | both answers must carry the same version (ETag, else the date); an answer without one is refused |
| bytes that change while the page copies them | a byte once given is never written again; if the whole piece differs there, it is read again |
| an answer for another place in the file | its `Content-Range` must begin where we asked |
| 200 instead of 206, a short body, a cut connection, 502 | tried again as before, and after that the old read |
| a dead worker with a piece half here | the page reads for itself after 4 s |
| memory | two shared buffers of 2 MB, used again and again; at most 4 MB more of cut-off downloads |

**Two of these were wrong before too,** and are now right for every read: an answer for another place was used as it came, and a
download that had been cut off was continued without looking whether the file was still the same one.

The first draft of this change failed 9 of the 16 fault tests. It put two versions of a file into one piece, stood still for 70 s
after the worker died, and made 11 shared buffers (18.7 MB) for 18 reads.

## Proof

- `streamfs-bites.test.ts`: the real page code, the real worker and a web server that fails on demand. Every byte is compared.
- `streamfs-needfirst.test.ts`: a simulated line at 1, 2.5, 10 and 50 Mbit/s, three ways of walking, two paces. In all 24 cases the
  sum of all waits is lower and the longest wait is not longer. It also checks that an urgent request that waits for a bite gets its
  answer when the bite fails or is dropped (findings 928 to 932 wait for it).

| line, files all over the archive, one a second | all waits, before | now | the longest, before | now |
|---|---|---|---|---|
| 2.5 Mbit/s | 264.1 s | 224.6 s | 6.77 s | 6.77 s |
| 10 Mbit/s | 67.8 s | 28.2 s | 1.74 s | 1.74 s |
| 50 Mbit/s | 15.4 s | 2.6 s | 0.40 s | 0.08 s |

The simulated line loses nothing when a request is cut off; a real one loses what was on its way.

- **Real browsers** (Chromium 159 and Firefox 161, headless; the reader alone, not the game; a local server at 50 Mbit/s and 40 ms that
  answers every 17th request with 502 and cuts every 23rd). 60 reads all over the archive, then every piece whole: no wrong byte.
  One run each on a loaded laptop:

| browser | the middle wait, before | now | all 60 waits, before | now | the longest, before | now |
|---|---|---|---|---|---|---|
| Firefox | 485 ms | 67 ms | 23.0 s | 7.5 s | 1.34 s | 0.96 s |
| Chromium | 471 ms | 68 ms | 24.7 s | 12.7 s | 2.53 s | 1.73 s |

**Still open, not from this change:** in Firefox a read right after the start can stand still although its answer is here (the old
reader: 70 s and an error; this one: 50 s and the right bytes). The worker freezes while it asks how much storage is left and the page
is blocked. That is being fixed separately and belongs in the same build.

**To prove it in the game:** s905 with `MEASURE_ON=1 MEASURE_PASSES=area,nobites`, once as it is and once with
`MEASURE_NET_KBPS=2500`. Compare the two `RESULT` lines: blocking reads and their ms. In the `[telemetry]` lines `sfsBites=early/failed`
must count up with 0 failed. The harness server sent no version with its answers, so every bite would have been refused there;
`play/server.py` sends one now.
