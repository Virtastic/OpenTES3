# 1486: you go back to your own world, your quest sends somebody away in that moment, and they stand there again on your screen

- **Where:** `server/src/core/worldstate.ts` (`pushViewShift`).
- **What:** a friend stops seeing the leader's world (the party parts, or the leader changes). Whom the leader's quests had hidden is shown to them again. A
  line of their own quest that hides the same person in that moment crosses this on the wire: the page hides them, and then "shown" arrives and they stand
  there again. The record says hidden. It stays so until the cell is loaded again.
- **How to reproduce:** see the test. In the game it takes a line said within the travel time of the message.
- **Who:** a friend whose party parts, or changes its leader, while they talk. **Severity:** low (rare; the record is right).
- **Root cause:** after a whole picture of a cell the server says a client's own report again for 10 s, because the client may have sent it before the picture
  arrived (OT3-993). A change of worlds sent as single changes did not count as such a picture.
- **Fix:** it counts as one.
- **Proof:** `server/test/questmpleave1486.test.ts` (real server; failed before the fix: the last word was "shown"). Found by `questmpmix.test.ts`, seed 778.
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2753.
