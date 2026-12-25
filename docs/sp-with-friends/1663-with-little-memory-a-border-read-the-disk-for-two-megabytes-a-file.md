# 1663: with little memory, a cell border read 2 MB from the player's own disk for every small file

- **Where:** `play/streamfs.js` (`readSync`, `partSync`, the worker's `readPart`). Page only.
- **What:** the low tier keeps 48 pieces of 2 MB (96 MB) of the game's archives in memory. One place reads files out of more
  pieces than that, because the archives are not in the order of the places. So at a border most reads were of pieces that are
  on the device already but no longer in memory, and each was read whole, 2 MB for a file of about 20 KB, with the game stopped.
- **Who:** devices that report 4 GB of memory or less (or `?tier=low`); a laptop that reports 8 GB keeps 384 MB and is not
  affected. **Severity:** high there. The live build has it.
- **Fix (OT3-2869):** once the game runs, such a piece is read by its 512 KB part. The memory limit stays 96 MB and is counted
  in bytes, so it holds parts of four times as many places. A piece that is not on the device is fetched whole, as before; the start
  reads whole pieces, as before. `?part=0` switches it off; `?part=128|256|512|1024` tries a size on any tier.
- **Counted** on the retail archives (a model of three walks at the low tier's view, not the game): reads at a border, p90 and
  worst, and what they cost. NVMe: measured cold in Chromium on a busy machine (9 ms for 2 MB, 2.5 ms for 512 KB,
  1.7 ms for 256 KB). Hard disk: **assumed**, 13 ms to find the place and 9 ms a MB; none was at hand.

| memory, piece | reads at a border, p90 / worst | worst, NVMe | worst, hard disk (assumed) |
|---|---|---|---|
| 96 MB, 2 MB (before) | 20 to 22 / 28 | 0.25 s | 0.86 s |
| 128 MB, 2 MB | 13 to 15 / 20 | 0.18 s | 0.62 s |
| 192 MB, 2 MB | 1 to 3 / 6 | 0.05 s | 0.19 s |
| **96 MB, 512 KB (now)** | 18 / 28 | 0.07 s | 0.49 s |
| 128 MB, 512 KB | 5 to 9 / 22 | 0.06 s | 0.39 s |
| 96 MB, 256 KB | 13 to 22 / 39 | 0.07 s | 0.57 s |

- **What it does not do:** the reads that remain are mostly first reads of a place, which more memory does not remove.
  On a hard disk the finding of the place dominates, so smaller parts than 512 KB are no better there.
- **Proof:** `server/test/storeparts1663.test.ts`, the whole reader with a file store, every byte compared: right bytes over the
  edges of parts, pieces and the file, the limit in bytes, a stopped worker, `?part=0`. Not run in the game: `sfsParts` in the
  5 s telemetry line counts them; s2070 on low with and without `?part=0` compares `sfsStallMs`.
