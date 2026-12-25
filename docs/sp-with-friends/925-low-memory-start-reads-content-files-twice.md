# 925: on a low-memory device the start read the game's content files twice from the disk, a piece at a time

- **Where:** `play/streamfs.js` (the pieces kept in memory while the game starts).
- **What:** the page fetches Morrowind.esm, Tribunal.esm and Bloodmoon.esm before the engine runs, so that the engine
  finds them in memory. A device of the low memory tier keeps 48 pieces of 2 MB, and the three files are 50. The engine
  goes over them twice (`ESMStore::load`, then `countAllCellRefsAndMarkKeys`). The first pass threw out what the second
  reads first, and from there on every piece was gone when its turn came, read back with the page frozen.
- **Live** (216 h to 2026-12-22): 3 of 61 starts ran in this tier. One read 30 pieces back in 35.6 s, first frame after
  45 s; one took 9.6 s; the third left no mark.
- **Who:** phones, tablets and small laptops, at every start. **Severity:** medium.
- **Fix (OT3-2257):** while the game starts the page keeps the content files whole and 24 pieces more, 148 MB instead of
  96, and gives the room back when the loading screen goes. Devices with more memory are unchanged. Content files over 144 MB (a
  heavily modded single-player set) are not held: keeping half of them helps neither pass.
- **Proof:** `streamfs-startkeep.test.ts` plays both passes over the real page code: pieces were read back before, none
  now. Not run on such a device. **Page only.** Live: a start that says "40 in memory" or "66 in memory" has no
  `[sfs] slow read Morrowind.esm` after it.
