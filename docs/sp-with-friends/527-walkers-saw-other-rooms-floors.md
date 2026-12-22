# 527: an NPC took the floor of somebody else's room for its own, and could walk off an edge

- **Where:** `World::getDistToNearestRayHit` (`mwworld/worldimp.cpp`) and its three callers: the cliff guard of findings 144
  and 145 (`aipackage.cpp`), the look for a pit before a shortcut (`pathfinding.cpp`), a wanderer's look for water
  (`aiwander.cpp`); and `hasspherecollisioncallback.hpp` (is this spot taken by somebody).
- **What:** the sim peer holds every interior with a player in it in one physics world, one through the other, because the
  game builds them all around the same point. A body or a ray stays in its own room (findings of OT3-874 and 875), but a
  ray has to say whose it is, and these did not. They met the floors of all rooms.
  - Over a chasm the guard found the floor of a stranger's cave and let the NPC walk on: Dagoth Ur could go into the lava
    again (finding 144) while somebody stood in the wrong other cave.
  - The other way round is possible too: a stranger's floor in between looks like a step too high, and the NPC takes no
    short cut.
  - The water of its own room was not seen at all, since a room's water only answers to a ray of that room.
  - Somebody who stood in another room took up the place a wanderer wanted to go to.
- **How often:** of 1,318 retail interiors each overlaps 564 others (the median; a floor or wall piece within 256 units to
  the side, from 300 below to 100 above). Only 11 overlap none. Akulakhan's Chamber overlaps 508. Outdoors nothing changes
  but the ray's own body.
- **Who:** any NPC that fights, follows or wanders indoors while others play in other interiors. **Severity:** medium.
- **Live:** no cliff line in nine days of the log; a walker that goes over an edge writes none.
- **Fix:** the call now takes the body whose way it is, and cannot be written without one. The spot check looks at the room.
- **Proof:** `server/test/roomrays527.test.ts`: pins on every caller (failed before), and the guard's own header on the host,
  which walks on over a stranger's floor. Syntax gate. Not run in an engine.
- **Needs:** peer rebuild. The client has one room, nothing changes there. OT3-2379. Finding 1091 touches the first lines of
  `clampWalk` too: keep both.
