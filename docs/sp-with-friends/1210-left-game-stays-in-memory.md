# 1210: the game a player left stayed in memory beside the next one

**Status:** fixed, not deployed (page only: `play/index.html`, `play/streamfs.js`; ships with the next engine image). OT3-2304.

**Where:** Exit from the in-game menu (online: to the character screen; single player: to the front page), and any
reload of the game page.

**What the player saw:** nothing directly. The browser held two games at once: on a machine with 8 GB this is where
"this page is using too much memory" and a killed tab come from.

**Evidence (live, 2026-12-09 to 12-22):** of 30 sessions that began within two minutes of the same place's last one,
13 began with 720 to 920 MB in the page's JavaScript count where 340 to 500 is normal: 9 after Exit, 4 after a reload.
One more did after six minutes on the character screen. The extra is the size of the old page's cache of data files
(192 pieces of 2 MB). The engine's memory (500 to 700 MB in use) is not in that count at all.

**Cause:** the game went to the character screen with `location.href`, which adds an entry to the tab's history, so the
browser may keep the page before it for a press of Back (the back/forward cache). Nothing in the page says no to that.
A reload does not keep the page, but the browser frees it only at its next collection.

**Reproduced** in Chromium 159 with a page of the same shape (192 x 2 MB, a shared 1.5 GB engine memory with 500 MB
written, three workers; no game, no GPU), memory of the tab's process after leaving:

| how the page is left | kept by the browser | after 1 s | after 20 s | after 30 s |
|---|---|---|---|---|
| `location.href` (before) | yes | 1016 MB | 1016 MB | 1016 MB (still so at 60 s in a second run) |
| `location.replace` | no | 1013 MB | 1012 MB | 128 MB |
| `location.replace` + pieces handed back (now) | no | 628 MB | 628 MB | 127 MB |
| reload (before) | no | 1009 MB | 1008 MB | 128 MB |
| reload + pieces handed back (now) | no | 629 MB | 628 MB | 127 MB |

Holding a Web Lock does not stop the browser from keeping the page.

**Fix:** what the game leaves to takes its place in the history (`__omwLeaveTo`), so Back from the character screen goes to
the page before the game and not into a game whose session has ended. In `pagehide` the page empties its cache of
data files (`StreamFS.release()`); a page the browser does bring back reads them again.

**Not covered:** the browser's own Back button or a typed address on the same site can still make the browser keep the
page (its data files are handed back, the engine's memory is not). After any way out, the engine's memory goes only at
the browser's next collection, about 20 to 30 s later; a page cannot free shared memory itself.

**Proof:** `server/test/leftpage1210.test.ts` (failed before). Not seen on the real game: jsMb of the first telemetry line of
a rejoin should stay under about 550 on the high tier after the next release.
