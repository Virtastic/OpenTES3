# 1751: While somebody was in a cave with water, the simulator laid that water under the whole island's paths

- **Where:** the simulator. `openmw/apps/openmw/mwworld/scene.cpp` (`loadCell`, `unloadCell`, `addObject`), `worldimp.cpp` (`phaseTagChanged`),
  `openmw/apps/openmw/mwmechanics/pathfinding.cpp`. The rule is in `mwmp/navrooms.hpp`.
- **What:** the simulator holds every room with a player in it at once, one through the other round the point 0,0 of the map. The physics keeps
  them apart (OT3-874); the navmesh has no rooms, and everything went into the one of the outdoors:
  - **Water.** A room's water is a plane without an end. 237 rooms have water. Every outdoor tile built while one of them was held got that plane in it:
    ground near its height was no longer ground. Such a tile also matches none kept in memory or in `navmesh.db`, so it was worked out anew and
    stored once more, for each water level and body size.
  - **Leaving.** Rooms without a place on the map carry the coordinates 0,0. Unloading one took out the water of the outdoor cell 0,0.
  - **Walls and path grids** of the held rooms lay in the tiles round 0,0, for people outdoors there and for those indoors alike.
- **Who:** everybody outdoors while anybody is in a wet room (sewers, grottos, many caves); load on the simulator. **Severity:** medium.
- **Live:** the build that is live (8093645c) has it. How much of the 167 MB of `navmesh.db` comes from it is not known.
- **How it was found:** by reading, after finding 1750.
- **Fix:** the navmesh holds the outdoors and the one room the simulator's own body is in. In the rooms it only holds, people walk by the room's own
  path grid, which is what Morrowind does, and what they did already: their rooms had no tiles unless the simulator's body stood near 0,0.
- **Left as it is:** a body size that only lives indoors still gets its own outdoor mesh. Taking it out needs a count by place.
- **Proof:** `server/test/simtileshare.test.ts` (the rule is run, the callers are pinned). Syntax gate. Not run in an engine.
- **Needs:** peer rebuild. **Ticket:** OT3-2815.
