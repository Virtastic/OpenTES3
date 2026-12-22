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

## What one game holds, and what an 8 GB laptop can take

MB at 1920x1080. **M** = measured (live log or the published files), **C** = worked out from the settings and the page's own
formula (`omwRtBudget`), **E** = estimate. The engine's figure on the live site comes from a counter that reads too low
(finding 424), so the lower end is what it said and the upper end is a guess; only one live load ever went past 1536.

| | low | high, integrated graphics (an 8 GB laptop) | high, own graphics card |
|---|---|---|---|
| data files kept by the page (C) | 96, 148 while it starts | 384 | 384 |
| `openmw.data` (M), sounds as the browser keeps them (C, at most) | 48 + 48 | 48 + 128 | 48 + 128 |
| *the page's JavaScript count, live (M)* | *about 190 later, 325 at first* | *439 after 30 s, about 490 at first* | *the same* |
| engine memory in use (M/E) | 260 to 600 | 480 to 900 | 480 to 900 |
| engine code (E), an empty page (M) | 100 + 130 | 100 + 130 | 100 + 130 |
| render targets (C) | 93 | 127 | 273, on the card |
| textures and geometry on the GPU (E) | 100 to 200 | 150 to 300 | 300 to 500, on the card |
| **one game** | **about 0.9 to 1.3 GB** | **about 1.4 to 2.1 GB** | **1.2 to 1.7 GB, and 0.6 to 0.8 GB on the card** |
| the left game on top, before this fix | | **+0.9 to 1.3 GB** | the same |

An integrated GPU takes its memory from the same 8 GB. Windows and an open browser leave about 3.5 to 4 GB (E): one game fits, two at
once with a few other tabs do not. After this fix the second game's peak is its own plus the old engine memory for 20 to
30 s. The filling of the cache before the start adds no more than about 30 MB to the cache itself (measured the same way as
the table above, with and without the worker's extra copy: no difference). A door adds nothing to the page's count, whose
cache is bounded; what it adds to the engine's memory cannot be read from the live log.

Not lowered: 128 pieces instead of 192 on 8 GB machines would save 128 MB and was measured to stall (August: 2.7 s against 1.9 s
in Balmora), and freezes are the other complaint.

## What a door holds at once (calculated, 2026-12-22)

`changeToInteriorCell` unloads the old cells first, but their models and textures stay in the resource cache for 5 s
(`cache expiry delay`), so for those seconds both places are in memory. Letting go of everything before the load could save at most the
smaller of the two, and that is the room. All 1,325 interiors of the retail files with the asset pack on top, each counted
as its models three times (as read, for drawing, for collision) and its textures twice (memory and GPU):

| | models | textures | together |
|---|---|---|---|
| the largest room (Ald-ruhn, Guild of Mages) | 5.4 MB | 2.9 MB | 21.9 MB |
| the middle one | | | 4.9 MB |
| for comparison, Seyda Neen, 5x5 cells | 10.5 MB | 6.7 MB | 44.9 MB |

No room is over 25 MB, on any tier, since a room does not depend on the view distance. Not counted: the bodies of the people in it
and each object's own node (some 435 objects at most in the rooms above). Those would have to be four times the rest to reach
100 MB. **Nothing was changed:** an earlier release would save about 20 MB and make the way back out read everything again. Not
calculated: a journey from one place outdoors to another, where the smaller of the two is a town with its distant land.

**Game proof:** s2147 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium against a real server without a sim peer,
with the engine of e737b7183: after Exit from the menu the game was out of the tab's history and
its memory let go. On the page from before the fix the same steps fail under this number.
