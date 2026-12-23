# 1347: a single-player start to the title menu waited for the archives one piece at a time, with the page frozen

- **Where:** the boot list in `play/index.html`.
- **What:** before the engine runs, the page downloads what the start will read, several pieces at once and with a moving
  bar. The archives' pieces were in that list for a new online character and, since finding 924, for a returning one. A
  single-player start to the title menu had neither, so the engine asked for each 2 MB piece itself and the page stood still.
- **Live** (hotfix 13, 2026-12-09 to 12-23, totals only): 71 s from engine start to the first picture, in Firefox. 30 waits
  are named, 53 s, and 30 is all a page writes: 28 were pieces of the archives, 2 a loading picture (finding 923).
- **The larger count:** 413 starts are in the log, but 340 of them are the free demo. Of the 73 starts with the retail
  game **13 stood 10 s or more** (12 online, 1 single player; 9 different people). In every one of them the page waited for
  files before a place was known: archives 139 s (924, and this one), content files on a low-memory device 40 s (925),
  loading pictures 48 s (923). None of the three fixes is live. All 13 had the content files stored or fetched and not the rest.
  - It is not the renderer: 13 of 44 on WebGPU and 0 of 29 on WebGL2, but those 29 are 5 people, two of whom made 22 starts with everything stored.
  - Without the named waits a start takes 4.1 s in the middle on WebGPU and 1.9 s on WebGL2. Finding 826 is part of that.
- **Who:** single player with the hosted files, at the first start and whenever the browser has dropped them. **Severity:** high for them.
- **Fix (OT3-2857, page only):** such a start has a list of its own, 43 pieces, recorded with `StreamFS.bootSet()` from a
  real one (Firefox 162, retail data and asset pack). Nothing is fetched that the start would not read.
- **Proof:** `titlemenustart.test.ts`: only that start gets the list, and every archive piece the live start waited for is
  in it, with the archives' directories. In Firefox 162 the time stood still before
  the menu fell from 11.8 to 2.2 s on a line of 100 Mbit/s and from 40.0 to 2.2 s on one of 20 (one run each; table in finding 1348).
- **"New Game"** from the menu read the prison ship the same way: finding 1348.
