# 660: the prefetch forgot the textures of every model it already had

- **Where:** `play/streamfs.js`, the worker's `prefetchFiles`.
- **What:** the cell prefetch learns which textures a model uses by reading the model's bytes, after it
  has downloaded them. A 2 MB piece of an archive that the page already held in memory (184 of the boot's
  281 pieces) or had asked for earlier was left out of the request, and every model inside such a piece
  was then skipped. Its textures were never fetched ahead.
- **What the player sees:** the game freezes for 0.3-2 s each time one of those textures comes into view.
  On a slow line this is most of what a "texture not loading" looks like: nothing moves, then it is there.
- **Live, 2026-12-10..22:** `Morrowind.bsa@252MB` blocked 12 sessions, ten of them new characters leaving
  the prison ship, always `pf=0` (never asked for), 9.1 s together. The piece holds `tx_vine_01.dds`, the
  Bitter Coast parasols' texture. Of the 21 pieces that blocked on that step, nine more are only reachable
  the same way (Fargoth's face, the silt strider, chimney smoke, leaves, doors, barnacles).
- **Reproduce:** `server/test/streamfs-texture-scan.test.ts` (the real page and worker source).
- **Who:** everyone who streams the hosted data. **Severity:** high.
- **Fix:** such a piece is read back from this device's store for the scan, never downloaded for it. One or
  two pieces are held at a time, and each model is scanned once per page.
- **Proof:** two of the test's three cases failed first. Not run in a browser. Page only: no engine
  rebake. OT3-1921. Proof run: `[sfs] slow read Morrowind.bsa@252MB` gone when leaving the ship.
