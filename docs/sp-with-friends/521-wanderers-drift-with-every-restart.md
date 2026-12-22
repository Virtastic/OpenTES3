# 521: a wandering NPC or creature moved further from its spot with every start of the simulator

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`snapshotCell`, `applyEntryState`), `mp.wanderHome` and
  `mp.setWanderHome` in `mwmp/luabindings.cpp`, `mwmechanics/aiwander.hpp`.
- **What:** an actor that wanders does so around a home, which the engine takes from where the body stands at its first AI
  step. A save game stores that spot. The sim peer's record of a cell (the 5 s snapshot) kept the pose and not the home. A
  new peer put the body on the pose it was saved at, and that pose became the home. Every restart, and so every deploy,
  was one step of a random walk. Findings 862 and 864 did not change that; 862 made the pose arrive every time.
- **Measured** in the test, furthest from the content spot over ten restarts:

  | | may wander | before | now |
  |---|---|---|---|
  | guard | 1,024 | 3,258 | within 1,024 |
  | trader | 128 | 229 | within 128 |
  | creature | 4,000 | 7,311 | within 4,000 |

  The test walks to any point within the distance. In the engine a walk ends on a point of the cell's path grid, so walls and
  the cell's edge bound the drift; how far it went on the live server is not known.
- **Who:** 3,655 of the 4,798 placed people and creatures wander (indoors a median of 128 units, creatures 1,000). A trader
  is not behind the counter, a guard not at the gate, a quest's person not where the journal says. **Severity:** medium,
  grows with the age of the world.
- **Fix:** the snapshot says the home (`wander`) and the grant gives it back before the first AI step. A home the game itself
  moved (after following somebody) is kept too, as in a save game.
- **Not healed:** the first start after this fix has no home in the record and takes the pose, once more. A drift that has
  already happened stays until the actor respawns.
- **Reproduce / proof:** Lua runner, "finding 521": the real snapshot and grant code over eleven lives of the peer, with
  the engine's home rule as a model. Not run in an engine. Peer rebuild. OT3-2204.
