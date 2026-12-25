# 1087: with the browser's storage full, deleting old saves in the game made no room

- **Where:** `play/index.html` (`__loadUserStore`, the page's rules over emscripten's IDBFS).
- **What:** when the site's storage is full the page says so: "Download your save (Esc) or free some space, then save again."
  A player who then deleted old saves in the game's own menu and saved again got the same message, for ever. Nothing of
  that session reached the browser's store: neither the new saves, nor the deletes, nor a changed setting. After a reload
  all the old saves were back and all the new ones gone.
- **How to reproduce:** six saves of 5 MB, a quota just above them, save, delete three saves, save again.
- **Who:** single players with little free disk, or whose storage is taken by the game's own files (finding 1088). Live, in
  400 hours: 2 sessions logged `[syncfs] QuotaExceededError`.
- **Severity:** high for those it hits.
- **Root cause:** a flush is one IndexedDB transaction with everything that changed. The new save does not fit, so the
  browser takes back the whole transaction, the deletes too, and the next flush is the same again.
- **Fix (OT3-2309, page only):** after a refused flush the same work is done in parts: the deletes, the small files, then
  the saves one by one, the newest first. The message comes only for what still did not fit.
- **Proof:** `server/test/spstorefull.test.ts` (failed first). In headless Chromium 159 with the engine of 2e333f582 and a
  quota set over the DevTools protocol, F5 pressed after three of six saves were deleted:

  | | page before | page now |
  |---|---|---|
  | stored after the second save | the six old saves and a small first quicksave, unchanged | the three left and the new quicksave |
  | later flushes | all fail | all succeed |

**Game proof:** s2146 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium with the free demo and the engine of e737b7183: in a full storage
the two deletes and the save made after them were stored.
