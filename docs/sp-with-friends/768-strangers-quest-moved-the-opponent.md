# 768: a stranger's quest pulled an NPC out of somebody else's fight

- **Where:** `server/src/core/worldstate.ts` (`placedApart`).
- **What:** an NPC only quests show is one body for everybody whose quest shows them. While one player fought that NPC, a stranger's quest
  set the NPC down somewhere else in the same cell. The one in the fight jumped to that place, and the stranger got no copy.
- **How to reproduce:** two strangers whose quests both show the NPC. One fights, the other's quest places the NPC within the cell.
- **Who:** two strangers at the same quest at the same moment. **Severity:** low: it needs that timing and such an NPC.
- **Root cause:** finding 763 leaves the NPC of a running fight in the fight and moves that one. It asked whether anybody fights them, not
  whether this player does.
- **Fix:** an NPC that quests brought in is moved in the fight only by a player whose fight it is (who fights, struck a blow, or shares the
  kill in a party). Anybody else gets a copy of their own at the place. An NPC everybody sees who fights whoever is there (Dagoth Ur on
  his way to the Heart) goes on as before.
- **Proof:** `server/test/questmpplace763.test.ts`, "finding 768" (real server; fails without the fix). Found by
  `server/test/questmpmix.test.ts`. Server rebuild only. Not run in a browser.
