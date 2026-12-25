# 1484: a friend's script touched a body in the leader's world, and everybody the leader's quests had hidden, moved or killed stood in the room again

- **Where:** `server/src/core/worldstate.ts` (`pushViewShift`), called from `server/src/server.ts` (`settle`).
- **What:** a friend stands in the party leader's world. There somebody a quest had brought in lies dead. A script on the friend's page does something to that
  body (gives it an item, moves it). On the friend's screen everybody else in the cell then goes back to the shared world: whom the leader's quests had
  hidden is there again, whom they had moved stands at home, whom they had killed is alive. It stays so until the friend loads the cell again.
- **How to reproduce:** see the test; in the game it takes a friend whose own quest acts on an actor the leader has killed already.
- **Who:** a friend in the leader's world. The simulator and the records were right; only the friend's screen was wrong. **Severity:** medium (rare, but the
  whole cell is wrong then).
- **Root cause:** a script's effect that does not count in the leader's world is taken back on the page with the leader's word on this one actor. A body is told
  only with a picture of the whole cell (OT3-1501), and that picture was made from the one word.
- **Fix:** the picture is made from everything the world they see says of the cell.
- **Proof:** `server/test/questmpwhole1484.test.ts` (real server; failed before the fix: the hidden one was missing from the list). Found by
  `questmpmix.test.ts`, seed 761 with the tables as in the game files. The live build has the same lines (read).
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2731.
