# 773: a friend who joined where the leader's quest had brought an NPC did not see them

- **Where:** `server/src/server.ts` (`deliverShift`), `server/src/core/worldstate.ts` (`sendMoveShift`),
  `openmw/files/data/scripts/mp/objects.lua` (`takeHome`, `settleRelocated`), `actors.lua` (`homeFromQuest`).
- **What:** a quest brings an NPC from another cell (Bolvyn Venim to the Arena Pit, Brallion to Fara's Hole in the Wall).
  - A friend who joined the leader's party while standing there was not shown the NPC until they left the cell and came back.
  - Beside the NPC's home the friend had them switched off instead of moved.
  - A friend who left the party there kept seeing the NPC, and missed them at home until the next login.
- **Who:** parties whose stories differ. **Severity:** medium.
- **Root cause:** the change of world is told for the cells in sight that hold facts of either character. The fact about a moved NPC is filed under
  the NPC's home cell, which is usually out of sight. And the client had no way to take a moved NPC home again.
- **Fix:** the friend is told to move the NPC there, and home again when they part (or that the NPC is gone, when dead in their own story). The
  client also checks by itself: a home cell that no longer hides an NPC it had moved gets them back, and the cell they were
  brought to stops showing them when it no longer names them. A companion who walks with the player is left to the stream.
- **Proof:** `server/test/questmpjoin773.test.ts` (real server, 3 cases; the first failed before the fix, the other two were written with it), Lua
  runner (9 checks). Server rebuild and engine rebake. Not run in a browser.
