# 1882: a companion left behind walked towards its leader's numbers in another room

- **Where:** `openmw/apps/openmw/mwmechanics/aifollow.cpp`, `aiescort.cpp`, `aiavoiddoor.cpp`, on the sim peer; the repeat
  of a Follow that never started in `openmw/files/data/scripts/mp/companion.lua`.
- **What:** a companion stays behind (Recall, an Intervention, more than 800 units from the door) and its room is kept going by
  another player.
  - Following: it walks towards the leader's coordinates, which belong to another room. Indoors it pushes against a wall.
    Outdoors, with the leader in a house, it sets off across the land towards 0,0 as far as the simulator holds the cells.
    It is no longer where it was left.
  - Guiding: an NPC that leads somebody waits when they fall back. When the numbers of the two rooms happened to be
    close, it went on alone to its goal.
  - An NPC that steps aside for a door made NPCs within 100 units step aside too, in other rooms as well.
- **Why:** the original unloads the room that was left, so the question never comes up. The simulator holds all
  occupied rooms at once. OT3-875 taught fights, witnesses and hearing to compare the room first; these three were missed.
- **Who:** anybody whose companion or guide is left in a place where somebody else plays. Alone in the world: outdoors
  near one's own door only as long as the simulator still holds the cells. **Severity:** medium. Live build: has it.
- **Fix (OT3-3027):** with the leader in another room a follower neither starts nor walks, it stands and
  waits; a guide counts nobody as near who is in another room; doors concern their own room. A Follow with a time limit
  still runs out. On the client and in single player nothing changes (`roomsMeet` is always true there).
- **Proof:** `server/test/roomsapart1882.test.ts` (reads the source; 3 failed before), Lua runner, syntax gate. No engine was
  run, so nobody has seen it.
- **Needs:** peer rebuild.
