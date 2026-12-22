# 122: the page-cut tests threw ReferenceError (OT3-1586)

- **Where:** `server/test/{webgfxsettings,shadingpop,shadowcascades,edgeaa,hdrscene,scenedither,lookab,onlinecfg-pin}.test.ts`.
  Each one runs a slice of `play/index.html` in a vm.
- **What:** 28 tests failed with `ReferenceError: omwCacheExpiryLine is not defined` (26 tests) or
  `omwLookCfgLines is not defined` (2 tests). OT3-1548 (`?cacheexpiry=`) and OT3-1546 (look switches)
  made those slices call helpers that are defined at the page's top level, outside the slice.
- **Why it hid:** these tests skip when `play/` is absent, and it is absent in the peer image and in
  the coordinator's pinned `server/` snapshot. Only a run in a full checkout sees them.
- **Who is affected:** nobody in the game. The page itself is correct, so the only loss was test
  cover: the graphics, settings and online cfg pins.
- **Severity:** medium for test cover. It is not a player bug.
- **Fix:** `server/test/pagecut.ts` `withPageFns(html, cut)` prepends the page's own source of every
  top-level `omw*` function the cut calls and does not define, following calls transitively. A
  helper added later is picked up the same way.
- **Proof:** the 8 files plus cacheexpiry and lookswitches give 88 passed, 0 failed (before the fix,
  28 failed).
