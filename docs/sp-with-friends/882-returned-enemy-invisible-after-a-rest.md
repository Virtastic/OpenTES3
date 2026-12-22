# 882: an enemy the world brought back was invisible to a player who had rested three days

- **Where:** `openmw/apps/openmw/mwmp/luabindings.cpp` (`mp.resurrect`), `openmw/files/data/scripts/mp/actors.lua`
  (`MP_ActorMoveBatch`).
- **What:** when a cell loads, the engine deletes every corpse that is 72 hours old. It goes by the player's own clock,
  and a rest moves that clock for the one who rests (DECISIONS OT3-1096). The shared world keeps its own count, 12 to
  72 game hours, and then stands the actor up again. The player's engine did what it was told: it revived the actor.
  But the body was deleted, and a revive did not bring it back. The enemy walked and struck, and that player saw nothing
  until they reloaded the page.
- **Repro (from the code, not played):** kill the slavers in Addamasartus, rest four days outside, come back half an
  hour later when other players have been there. Everybody else sees them standing.
- **Who:** anyone who rests or waits 72 hours in all, or plays 2.4 hours on end, after a kill, and returns to the place
  in the same session. It touches every placed actor the shared world gives back: about 1,860 hostile and quest actors
  of the retail data. Levelled creatures are not affected, they come back as new ones. **Severity:** high when it
  happens.
- **The sim peer too:** if it loads the cell while the death still counts (whoever killed the actor is back between 72
  and 96 game hours, OT3-641's killer hold), it deletes the body as well, and the actor then stayed away for everybody
  until the peer started again. In the usual order the revive comes first and nothing is lost: that is what the live log
  shows (Addamasartus 2026-12-17, 96 real hours after the kill).
- **Not new:** finding 158 is the same loss by the Dispose of Corpse button, and was fixed for that button only.
- **Fix:** `mp.resurrect` puts a cleared body back into the world, once it is alive. A living actor that a script
  deleted stays deleted, and an actor in the middle of a Lua teleport (which looks deleted for a frame) is left to the
  teleport. If the client had also lost its puppet row (the simulator started again), the first pose of an actor whose
  death the cell's record no longer lists stands it up. Corpses still disappear after 72 hours as in vanilla.
- **Proof:** `clearedrevive882.test.ts` runs the real `clearCorpse`, `World::deleteObject`, `World::undeleteObject` and
  the revive step on the host: 3 of 7 checks failed before, all pass after. Lua runner "882": 2 of 3 checks failed
  before, all pass after. Not played in a game, and not seen in the live log, which cannot show it. Scenario s2017
  (not run). OT3-2166.
- **Needs:** engine rebake + peer rebuild.
- **Finding 070** (a player's report of an invisible enemy on return, never reproduced) looks alike. Nothing shows that
  this was the cause: that report has no rest in it.
