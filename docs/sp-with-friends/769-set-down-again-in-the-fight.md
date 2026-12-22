# 769: set down again in the middle of the fight, an NPC was replaced by a new one without wounds

- **Where:** `server/src/core/worldstate.ts` (`rekeyRest`).
- **What:** a quest had set an NPC down somewhere. The player fought that NPC, and in the fight the quest set them down once more. The wounded
  opponent was gone, and a new one in full health stood at the new place, not fighting.
- **How to reproduce:** place an NPC within its cell by a quest effect, fight, place the NPC again.
- **Who:** also a player alone. **Severity:** low: found by a randomized test; no retail quest is known that does it.
- **Root cause:** the copy of an NPC a quest set down belongs to the place. Finding 765 lets it go along when another quest effect changes
  its player's key, but only while the place stays the same. The copy of a private fight is moved instead (finding 763).
- **Fix:** when the quest of the player it fights sets it down anew, that body goes to the new place, with its wounds. A stranger at the old
  stage gets one of their own where their quest put it.
- **Proof:** `server/test/questmpplace763.test.ts`, "finding 769" (real server; fails without the fix), and `server/test/questmpmix.test.ts`, which
  found it. Server rebuild only. Not run in a browser.
