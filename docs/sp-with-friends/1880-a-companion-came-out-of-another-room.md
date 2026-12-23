# 1880: a companion left behind in another room was pulled across the world by the next door

- **Where:** `openmw/files/data/scripts/mp/global.lua` `canFollowThroughDoor` (the sim peer carries a leader's followers).
- **What:** a companion or escort stays behind in a tomb: its leader cast Recall or an Intervention, or it was more than 800 units
  back at a door. Later the leader leaves a shop in a town, and the companion stands beside them. An escort can reach its goal
  that way without the walk.
- **Why:** who comes along is asked by distance alone, 800 units from where the leader stood. The original asks the same, but only of
  people in the loaded cells. The simulator holds every room at once, and each interior has its own coordinates round 0: "200 units
  away" can be another dungeon. Summoned creatures were not affected (finding 107 looks in the caster's own cells).
- **Who:** anybody whose companion waits in an interior while they use doors elsewhere, alone or not. By chance of the two spots.
  **Severity:** medium. Live build: has it.
- **Fix (OT3-2986):** the follower must be in the leader's own cell, or outdoors in a neighbouring one.
- **Proof:** Lua runner, "finding 1880" (the real function, two of its checks failed before). Not played.
- **Needs:** the server image (Lua the simulator runs).
