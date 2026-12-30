# 3866: two friends through a door at once, and both companions stayed outside

- **Where:** `openmw/files/data/scripts/mp/variants.lua` (`applyCellState`, `leaderLeft`), on the simulator.
- **What the player sees:** two friends of one party, each with a companion, go through a door in the same moment. Inside, neither companion is there. They stand outside again once a player goes back.
- **Who:** friends who travel together with companions. **Severity:** high for them.
- **How it was found:** s2222, the new point 222241 (both through the guild hall's door at once, again and again), written because the play that passed had not met the timing of finding 3865. Second round, 64 ms
  between the players (29 December, engine f3725fe4e8fc).
- **Cause:** a companion crosses with the body of their player, and the simulator says so a frame or more later. With the last player gone, the server's list for the street names no companion of theirs any more. That
  list came first, and the simulator took both bodies away. The grace of finding 2104 is for a place that is let go; the street was still held.
- **Fix:** a companion who is not on the list, and whose player has gone out of the place (or is in the air), waits the same three seconds. In that time the crossing is said and the server files them in the new room.
  Whoever is left behind for good goes after the three seconds; with their player still there they go at once, as before.
- **Proof:** Lua runner, "finding 3866" (red without the fix). s2222 222241 has to pass on the next build. Simulator script: needs a new engine and server image.
- **Ticket:** OT3-3867.
