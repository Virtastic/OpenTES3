# 1446: you closed the page on a dead line, and nobody came along

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (`followKeyOf`), `server/src/core/worldstate.ts` (`storedFollow`).
- **What the player notices:** an NPC agrees to come along, nothing moves, they reload the page. The journal has the stage, the NPC stands there for
  good. What 1442 had left open.
- **Who:** whoever reloads or closes the page in those seconds. **Severity:** high for whoever it hits, rare.
- **Root cause:** the browser keeps for the next page only what is plain text. "They follow me now" named the NPC by an engine handle.
- **Fix (OT3-2675):** it is stored with the NPC's place in the game files, as finding 1162 did for a script's variables; so is "wait here". The server
  takes it by that name only in the first minute of a session, and by the same rules as before (the talk the line cut, the cell). The new page is told
  as well, for its copy of the NPC knows of nothing.
- **Proof:** Lua runner, three `finding 1446` checks; `deadfollow1442.test.ts` ("1446"): an ordinary NPC, a quest NPC, and who is refused. Not played.
- **Left:** an NPC a script placed during play has no place in the files. What the talk did to the NPC's disposition is still lost by a reload, and so
  is a walk a line sent somebody on (AiTravel).
- **Needs:** an engine rebake (client Lua) and a server rebuild, together.
