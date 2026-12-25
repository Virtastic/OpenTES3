# 1291: after a rest the weather was not the friend's beside you

- **Where:** `openmw/apps/openmw/mwworld/weather.cpp` (`updateWeatherTime`), `mwmp/puppets.cpp` (`keepsToldWeather`),
  `mp.setRolledRegions`, `openmw/files/data/scripts/mp/world.lua` (`tellRolledRegions`).
- **Who:** anybody in a region whose weather another player (or the simulator) holds. Alone in a region: not affected.
- **What:** the engine forgets the weather of every region each 20 hours of the character's own clock, and rolls a new one.
  A rest, a trip, training or a jail term moves that clock for one character only (OT3-1096), so whoever had rested stood
  in rain beside a friend in the sun. The same came about every 40 minutes of plain play, and on walking into a region whose
  weather had been forgotten. It lasted until the holder spoke again (60 s at most) and the sky had turned back.
- **How to reproduce:** two players in one region; the second to arrive rests 24 hours outdoors.
- **Severity:** low to medium (looks; also the sound, and the torches rain puts out).
- **Fix (OT3-2427):** a multiplayer client keeps the weather the world has told it for a region until the world says the next.
  It still rolls the regions it holds itself, and those its own character's ModRegion changed. Single player and the
  simulator keep the original's rule.
- **Not changed:** when the HOLDER rests, the region's new weather is everybody's, as before.
- **Proof:** `weatherexpiry1291.test.ts` compiles the real function and fails without the fix; Lua runner "finding 1291".
  Not seen in a running game. Engine rebake (C++ and client Lua together).
