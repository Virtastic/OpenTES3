# 2655: arrows hit nothing in a room that lies lower than the sea

- **Where:** `openmw/apps/openmw/mwworld/worldimp.cpp` (`World::launchProjectile`), new `shotWaterCell` in `mwworld/waterplane.hpp`.
- **Seen:** in an old log of the simulator (s2187, 23 December): an archer in Balmora's Lucky Lockup at height -506, three shots, three times `avatar arrow hit: victim=none` at once. That scenario did not look for it.
- **What:** a shot that starts under water is thrown away, as in the original, which asks the cell the player is in. On the simulator "the player" is its own idle body. That stands outdoors, where there is
  always water, at about 0. So every arrow, bolt and thrown weapon that left the hand lower than that was "under water", in any house, tomb, mine or cave: no flight, no hit, and the arrow gone.
- **Who:** every player with a bow, a crossbow or throwing weapons, alone too, and every enemy archer. In 537 of the 1,005 interiors of the main game with people or creatures some of them stand that low, in
  356 all of them: Balmora's Eight Plates, Council Club and Lucky Lockup, many ancestral tombs, Dagoth Ur's facility. Live has it. **Severity:** high.
- **Not touched by it:** swords; spells, which ask the caster's own cell; somebody who stands right against the archer, who is hit before the water is asked.
- **How to reproduce:** shoot at anybody in the Eight Plates from a few steps away.
- **Fix (OT3-3602):** the simulator asks the cell of whoever shoots. The page and single player ask as before.
- **Looked at beside it:** a shot meets only what is in its own room, though rooms share their coordinates (OT3-874, OT3-875), and each room has its own water (OT3-913). Torches are asked for per cell already (OT3-2669).
- **Left:** where a player has moved the water with a lever (Old Mournhold, OT3-943), the simulator's water stays where the cell has it, for shots as for the arrow in flight: whoever stands in the part they have
  drained shoots into water.
- **Proof:** `server/test/shotwater2655.test.ts`; scenario **s2422**. **Written, not run.** Not played.
- **Needs:** a new simulator (C++); no change on the page.
