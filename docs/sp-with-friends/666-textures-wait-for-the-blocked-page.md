# 666: the textures of the cell being loaded were asked for only after the load

- **Where:** `play/streamfs.js`: `prefetchFiles`, `textureAt` (worker), `sendTexDir` (page).
- **What:** as a loading screen starts, the engine names the cell's files and the worker fetches them four at
  a time beside the engine's own reads. Which textures the models use is known only once the models are
  there. The worker told the page, and the page sent a second request. But the page is blocked in that very
  load and hears nothing until it is over, so the engine read every texture itself, one after another.
- **What the player sees:** long loading screens on a journey, a Recall or Intervention, or a door nobody
  stood near long enough: 0.3-2 s for each 2 MB piece not on the device yet, more on a slow line.
- **Live:** not separable from finding 660 in the log: both read `pf=0`.
- **Reproduce:** `server/test/streamfs-texture-urgent.test.ts` (the real page and worker source, with the
  page deaf).
- **Who:** everyone who streams the hosted data, the first time in each place. **Severity:** medium.
- **Fix:** before its first such request the page gives the worker the place of every texture (4845 names in
  retail). The worker scans each model as soon as it has arrived and fetches its textures next, ahead of the
  farther models. It lets a piece go once no model needs it; it used to hold the whole area's. The scan
  itself takes 3.5 ms a MB instead of 16 on the laptop, with the same names from 2440 retail models: the
  game's reads wait while the worker scans.
- **Proof:** the test's four cases failed first. How much shorter a loading screen gets was not measured.
  Page only: no engine rebake. OT3-1677 (its list of misses learned per cell is not built).
