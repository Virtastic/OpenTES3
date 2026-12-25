# 766: a second NPC told to follow took the first one off the simulator for up to two seconds

- **Where:** `server/src/server.ts` (`changeFact`), `server/src/phase/escort.ts` (`rekeyCell`).
- **What:** an NPC walks with a player and a second one is told to follow, to wait or to go. The body of the first one was taken down
  on the sim peer. Up to two seconds later a new one stood up in its place.
- **How to reproduce:** ask one NPC to follow, then a second one in the same cell.
- **Who:** anyone with two companions or escorted people, also alone. **Severity:** medium: it heals by itself, but the companion is gone
  from the screen for a moment and stops what it was doing.
- **Root cause:** a private copy is filed under a key made of all the quest facts of its player in that cell. A walk writes such a fact
  when it begins and when it ends, so the key changes. Finding 342 files the running walks under the new key at once, but not when
  the write was a walk's own. That is right for the walk that writes (it files its own copy) and wrong for every other one.
- **Fix:** every fact write files all the copies of that player anew before the peer is told the new key. Only the walk that is writing is
  left out. The same goes for the cell a quest moves somebody to.
- **Proof:** `server/test/questmptwowalk766.test.ts` (real server; fails without the fix) and `server/test/questmpmix.test.ts`, which found it.
  Server rebuild only. Not run in a browser.
