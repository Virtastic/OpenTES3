# 519: an NPC or creature that fell out of the world never came back

- **Where:** sim peer: `openmw/files/data/scripts/mp/voidheal.lua` (new), used by `actors.lua` (`voidHealOne`,
  `voidSpots`, `snapshotCell`); `mp.footing` in `openmw/apps/openmw/mwmp/luabindings.cpp`.
- **What:** OpenMW puts back a player who falls out of an interior and nobody else. Of the holder's own checks, one is for
  the players' bodies (`fallheal.lua`) and one for a placed NPC that lies still near its own spot (`placeheal.lua`). An
  actor placed by a script, a creature, a follower, and any body still falling were left. Every 5 s the place under the
  world was also saved with the cell, so the next start of the simulator put it back there.
- **Live:** 2026-12-21, Balmora: the assassin of finding 518 went from z -12,074 to -208,643 and was still falling when the
  player left.
- **Rule:** not how far it fell. Tarhiel's drop and Akulakhan's chasm are long falls of the game's own and end on a floor. A
  living body with nothing at all below it, at two checks 2 s apart, is lost (at five checks if it has not dropped: it may
  hover over the seam between two floor pieces, as 18 of the 5,226 indoor placements do).
- **Where it goes**, the next one if it falls again: where it was last over a floor; beside the player it was made for; its
  own placement; outdoors the land above it; beside the nearest player in the room (never an actor in the cell it is placed
  in). Three times in two minutes, then again later. A script's actor in an empty interior waits until somebody is there.
- **The record:** while a body has nothing below it, the cell's snapshot says the last good spot.
- **Cost:** one engine call per simulated actor every 2 s; a ray only for one that does not stand.
- **Reproduce / proof:** Lua runner, "finding 519" (the real `actors.lua` and `voidheal.lua` on a stubbed engine);
  `placespot.test.ts` checks the engine query's source. Not run in an engine: s2041 passes only if nobody falls, so it does not judge this. Peer rebuild. OT3-2167.
- **Who:** anybody meeting a script's actor, a companion's owner, a quest whose person was pushed through a wall.
  **Severity:** high.
- **Not covered:** a body pushed through a wall onto the floor of another room stands on something and stays.
