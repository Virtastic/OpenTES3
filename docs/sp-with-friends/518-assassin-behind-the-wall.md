# 518: an assassin placed behind the bedroom wall fell out of the world

- **Where:** `openmw/apps/openmw/mwscript/transformationextensions.cpp` (`OpPlaceAt`), `mwgui/waitdialog.cpp`
  (`onWaitingInterrupted`), `openmw/files/data/scripts/mp/global.lua` (`mpQuestSpawn`). The rule is
  `mwmp/placespot.hpp`, used through `World::spotBeside`.
- **What:** a script that places an actor beside the player (`PlaceAtPC`, `PlaceAtMe`), or a rest that is interrupted,
  asks for a direction and a distance. Vanilla tries that direction, then the other three, and takes the first with no
  wall between (`World::safePlaceObject`). A multiplayer client only names the spot and the sim peer builds the body
  there. The client named the first choice, untested. For a Dark Brotherhood assassin that is 128 units behind the
  sleeper; for a rest ambush, 220 units in front. An owed or event encounter stood 150 units off in both axes, also
  untested.
- **Live:** 2026-12-21 18:57:06 UTC, Balmora, Drarayne Thelas' House: the assassin was at z -12,074 six seconds later and
  at -208,643 at the end. The sleeper never met them.
- **Measured** on the retail data with the collision meshes, standing beside every bed in the game and facing it (8,969
  spots):

  | asked for | no floor at all below: first choice (before) | single player's four tries | now (sideways ray alone) |
  |---|---|---|---|
  | 128 units behind (the assassins) | 2,642 | 496 | 74 |
  | 220 units in front (a rest ambush) | 1,696 | 1,571 | 60 |

  In Drarayne Thelas' house: 3 of 5 before, 0 now. The last column's rest slips through a gap between two wall pieces;
  a second ray, straight down, now turns those spots down too.
- **Reproduce:** `server/test/placespot.test.ts`; Lua runner, "finding 518"; scenario s2041.
- **Who:** everybody who sleeps indoors with Tribunal's assassins about, the sleepers' ash zombies, the summoning
  quests, Hircine's hunt. **Severity:** high (the encounter, and its quest, is lost).
- **Fix:** one rule for the placement and for every spot that is only named. With a wall in all four directions
  multiplayer brings the actor nearer (half the distance, a quarter, the spot itself). Single player keeps OpenMW's
  behaviour to the letter. The peer sets the body down on the floor, as vanilla does. Several event creatures stand round
  the player instead of all in one spot.
- **Proof:** the rule compiled on the host and run in rooms of four sizes; the Lua runner on the real `mpQuestSpawn`; the
  measurement above. In a browser: s2041, three spots beside that bed, passed on `65b8c54f`, 24 December. Engine rebake **and** peer rebuild. OT3-2130.
- **Still open here:** how an actor that falls anyway comes back is finding 519.
