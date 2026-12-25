# 1088: the game files kept for the next visit filled the browser's storage, and no save could be stored

- **Where:** `play/streamfs.js` (the worker's stores `sfs-chunks-v1` and `mwdata-chunks-v1`), `play/index.html`
  (`__loadUserStore`).
- **What:** every downloaded piece of the game's files is kept in the browser for the next visit, up to about 1 GB. The
  browser gives a site one amount of storage for everything, and the pieces were stored until none was left. After that
  no single-player save and no setting could be stored: "This browser has no space left for this site". The player's
  disk may have been fine; it was the game's own copy that stood in the way, also a copy left by an online session when
  the player later started the free demo or their own files.
- **How to reproduce:** 100 MB in `sfs-chunks-v1`, a quota just below, start the free demo, press F5.
- **Who:** players on a browser that gives little storage (a full disk, a private window). Live, in 400 hours: 2 sessions
  of the hosted copy logged `[syncfs] QuotaExceededError` right at the start.
- **Severity:** high for those it hits: every save of every session is lost.
- **Root cause:** nothing ranked a save above a file that can be downloaded again.
- **Fix (OT3-2310, page only):** a save that does not fit gets its room from the stored pieces (`StreamFS.giveRoom`: the end
  of the biggest file, 64 MB at least), is stored at once, and the page keeps no more pieces in that session. Where the
  browser says truthfully how much is left, the store also stops 128 MB (or a tenth) short of the end. New Chromes answer
  "10 GB more than you use" whatever the disk holds, so there only the first part helps.
- **Proof:** `server/test/streamfs-room.test.ts` and two tests in `spstorefull.test.ts` (failed first). In headless
  Chromium 159 with the engine of 2e333f582 and a quota set over the DevTools protocol: before, every flush ended in
  `QuotaExceededError` and the save was never stored; now the 80 MB file gave 64 MB and the save was stored.
- **Left:** not run in Firefox or Safari. An import on the front page into a full storage still fails with the browser's
  own text; starting the game and saving once makes the room.

**Game proof:** s2146 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium with the free demo and the engine of e737b7183: in a storage full
of 100 MB of game files the next quicksave was stored.
