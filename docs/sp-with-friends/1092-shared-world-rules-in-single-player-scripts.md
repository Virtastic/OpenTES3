# 1092: sun damage, PlaceAtMe and the water commands followed the shared world's rules in single player

- **Where:** `openmw/apps/openmw/mwworld/weather.cpp` (`getSunVisibilityIn`), `mwworld/worldimp.cpp` (`spotBeside`),
  `mwscript/cellextensions.cpp` (`waterScriptCell`).
- **What:** three differences from the original in a single-player game, found by reading the engine against upstream OpenMW:
  1. a vampire burnt under the weather a script had last set for the region (`ChangeWeather`), also days after the sky had
     moved on: no damage in bright sun after a scripted storm, or full damage under clouds. The player was right;
  2. an actor placed beside a solid object (`PlaceAtMe` from an activator or a door) did not take that object for a wall, so
     it could appear on another side than in the original;
  3. `GetWaterLevel`, `SetWaterLevel` and `ModWaterLevel` acted on the cell of the script's own object, where the original
     takes the player's. The two are the same while one interior is loaded, so this showed at most around a door.
- **How to reproduce:** 1: `ChangeWeather` to a storm where a vampire is fighting outdoors, wait until the weather clears by
  itself. 2 and 3 were read, not seen in play.
- **Who:** every single player; rare.
- **Severity:** low.
- **Root cause:** the rules of findings 597, 518 and OT3-943, which the sim peer needs because it holds many cells and
  no sky of its own, did not ask where they ran.
- **Fix (OT3-2373, engine rebake):** without a server each takes the original's way. Online nothing changes.
- **Not ours:** a global script's target after a load is resolved exactly as upstream does it (`globalscripts.cpp`: by its
  number, or by its id when it has none), so nothing was changed there.
- **Proof:** `server/test/spvanillarules.test.ts` (3 of 3 failed first); placespot, cellwater and ownwaterscripts still pass.
