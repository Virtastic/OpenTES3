# 455: a first visit froze for good on the loading screen

- **Where:** `play/index.html`: `omwUsedHeapTelemetry` (the 5 s memory sample, OT3-1655, `ba3f4fead`), and every
  other page call into an engine export.
- **What:** `Module._x` exists as soon as the wasm is instantiated. The allocator is only set up in
  `initRuntime`, which the run dependencies hold until the game data is in. The memory sample runs every 5 s, so on
  a first visit it called `_malloc` during the download. That call never returned: the tab was frozen, with no
  error on the page or in the log. A reload got in, because the data was stored by then.
- **Live (nine days, anonymised):** 14 of 14 new accounts got no further than READY on their first page load. 7
  came back and joined on a later load; 7 never joined online. Of the page loads that fetched data, 2 of 3 never
  started the engine; of those with the data stored, 48 of 55 reached a first frame. In live since hotfix 12.
- **Reproduce:** a fresh browser profile on a link where the data takes more than 5 s.
- **Who:** every first visit, and every visit after the browser dropped the stored data. **Severity:** urgent.
- **Two more ways in, same root:** a paste during the download, and the settings save (`__omwSync`) behind a
  boot-time fatal overlay (`killEngine` makes `__omwRunning` false, and the guard asked `!== undefined`). Those
  returned, and then `initRuntime` itself spun. The resize handler had the same hole (read, not reproduced).
- **Fix:** `onRuntimeInitialized` first sets `Module.__omwRuntimeUp`; every page call into an export waits for it.
- **Proof:** `clientusedheap.test.ts` and `engineexportsearly.test.ts` (a scan of every export call in `play/`),
  failing before. Local rig with the live engine, software WebGL2 and a fresh profile at 150 Mbit/s: the live page
  hung 2 of 2, the patched page reached a first frame 2 of 2. Not run: WebGPU, the harness, a multiplayer join.
  Needs an engine image (the page ships in it). OT3-1842.
- **Live, counted again on 2026-12-23 over the whole run of 8093645c (since 12-09):** not only first visits. Of 148 page loads for the online game, 70
  went silent before the game started. 61 of them said their last word within the first 6 seconds with no game file read yet, which is
  where the 5 s sample falls; that it was the freeze is concluded from this, a frozen page cannot say so. Hit far more often with WebGPU (63 of 111)
  than with WebGL2 (5 of 35; two loads name no renderer). Loads came from 38 addresses; from 16 of them nobody ever got in. One tried 11 times in 48 minutes. Players with
  the data stored were hit too: one needed three loads four times running on 12-20, and one on 12-23 needed three loads and 18 minutes.
