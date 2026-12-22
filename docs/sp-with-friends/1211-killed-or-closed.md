# 1211: nothing said whether a tab was killed or closed

**Status:** fixed, not deployed (`play/index.html`, `server/src/net/http.ts`, `server/src/metrics.ts`: next engine image and a
server rebuild). OT3-2316.

**What was missing:** players report "page unresponsive" and "too much memory", and the server cannot see either. Of 35 pairs
of sessions within two minutes of each other (live, 2026-12-09 to 12-22) 25 were Exit, 2 the page's own reload after a graphics
failure, and 8 ended with close code 1001 and no word from the page. Chrome sends 1001 for a page that is closed and for
one that is killed. About 480 single-player starts in the same time have no connection, so nothing at all about their end.

**Fix:** while it runs the page keeps one small record in its own storage: when it began, the last sign of life, what it was
doing, the longest stand-still, engine, script and graphics memory, renderer, tier, the cell, hidden or not. When it goes it adds how.
The next start reads the records of pages that are gone, sends one `[boot] last run ...` line for each (three at most) and
deletes them. A record without an ending belongs to a page that was killed if its Web Lock is gone: the browser drops a
page's locks with its process and keeps those of a tab that hangs, sleeps or plays on in another window. No name,
account, character or address is in the record. It uses the tab id of the WebGPU start's marker (OT3-1732) and the
memory figures of the memory watch (OT3-642); the line goes the way of the other `[boot]` lines.

How to read it: `docs/PLAYTEST-OPS.md`, "Was the tab closed, or killed?".

**Proof:** `server/test/lastrun1211.test.ts`. The page's own block was also run in Chromium 159: after a reload the line said
`end=player`; after a 4 s stand-still and a crashed tab process it said `end=killed ... blockMs=3494`. Not run with the
game itself.

**Game proof:** s2146 (not run by the harness yet). Its steps ran on 2026-12-22 in headless Chromium with the free demo and the engine of e737b7183: the start after a
reload said end=player, the one after a crashed tab end=killed.
