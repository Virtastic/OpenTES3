# 805: the town's guards ran after a thief who had already gone

- **Where:** the sim peer. `mwmp/chaserange.hpp` (new), `mwmp/puppets.cpp` (`chaseLost`, `chasePicks`),
  `mwmechanics/aipursue.cpp`, `aicombat.cpp`, `actors.cpp` (`updateCrimePursuit`).
- **What:** a wanted player Recalls, or takes a strider, with guards behind them. A friend who stays in town sees the
  guards run off and stop at the edge of the loaded map, and they stay there as long as the bounty lasts.
- **Cause:** a chase ended when its target died, went indoors or changed phase. No distance ended it outdoors. In the
  single-player game this cannot show: an actor more than 7168 units from the player is not run, so the chase stops
  where it is. On the peer the friend keeps the guard running. The threat table drops a far player from an ordinary
  fight (4096 units, OT3-1077), but it leaves out guards, pursuers and fights with a wanted player. A guard also picked
  a wanted player with no distance test.
- **Live:** no case seen; the log does not record a guard's chase. Found by reading the code.
- **Who:** anyone in a town a wanted friend has just left. **Severity:** medium.
- **Fix:** outdoors, a chase or a fight with a player ends once they are 10% beyond the actors processing range, and
  the actor walks home as after any fight. A guard starts a chase only within that range. The bounty stays: the guard
  goes after the thief again when they come back into sight.
- **Kept:** indoors, NPC against NPC, the browser and single player are untouched.
- **Proof:** `server/test/chaserange.test.ts`: 4 of 4 failed before and pass after. One compiles the rule and plays a
  small model of a guard, a friend and a Recall; three pin where the engine asks it. Syntax gate ok. Not run on a peer.
  Peer rebuild. OT3-2108.
