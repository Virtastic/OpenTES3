# 2522: the conversation opened with somebody who was left behind

- **Where:** `openmw/files/data/scripts/mp/quests.lua`, `quests.onCellChanged`. **Ticket:** OT3-3410.
- **What a player notices:** a click on somebody, and in the same moment a script or a door takes the player elsewhere: the window opens with the one left behind, and nothing that is said counts. Closing it ends it.
- **Who:** everybody online, rare: the move has to fall between the click and the server's answer. **Severity:** low, nothing is lost. Found by reading.
- **Root cause:** a change of place let go of a conversation we had, not of one still asked for.
- **Fix:** that one is dropped too, and a late yes is given back to the server. Outdoors, over a cell's edge, with the other one still by us (1,024 units), it is asked for again, once the server has been told of the step: it takes back then what it gave before it.
  A greeting that a script forces has its window already and is left alone.
- **Proof:** `wasm-build/lua-tests/run.lua` ("finding 2522"); results on the ticket. **Not played.** Engine rebake (client Lua).
