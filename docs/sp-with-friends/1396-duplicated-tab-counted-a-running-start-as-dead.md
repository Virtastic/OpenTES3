# 1396: a tab duplicated while the game was starting took the running start for a dead one

- **Where:** `play/index.html` (`omwBootPending`, `pendingStart`, `omwSelectRenderer`).
- **What:** a start on WebGPU leaves a mark until the game has run in the world for 20 s, so that a tab killed on the way is
  noticed at the next start. The mark names the tab. The browser copies a tab's own storage when the tab is duplicated,
  the tab's name with it, so the copy read the living start as its own, dead one: it started with lighter graphics, and
  WebGL2 for that visit if one start had died before.
- **Who:** a player who duplicates the tab into a window beside it while the game starts. Behind another tab the first one
  is hidden and its mark does not count, so the usual "Duplicate tab" was not hit. **Severity:** low.
- **Fix (OT3-2558, page only):** the start holds a browser lock, as the "last run" line does (finding 1211), and the mark
  names it. A lock still held is a living page: nothing is counted, and the copy gets a name of its own. The browser drops
  a killed page's locks, so the same tab reloaded after a crash is still counted. Without locks, or without an answer
  within a second, it is as before. Only a page that finds a mark of its own asks.
- **Proof:** `server/test/bootpending.test.ts` "1396" (failed first).
- **Left:** read and tested on the host, not with two real windows.
