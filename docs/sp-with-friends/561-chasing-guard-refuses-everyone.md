# 561: a guard who chased a thief could not be talked to again

- **Where:** `mwmechanics/mechanicsmanagerimp.cpp` `reportCrime`, `scripts/mp/actors.lua` `MP_ActorAI`,
  read by `mwclass/npc.cpp` `Npc::activate`.
- **What the player sees:** a friend or a stranger steals something small near a guard. From then on that
  guard answers *you* with "in combat" and will not talk, for as long as you stay in the area. The thief who
  got away and comes back to that guard to pay is turned away too.
- **Who:** everyone in sight of a guard who chases somebody for a small crime. **Severity:** medium.
- **Root cause:** a theft is judged on the thief's client, and the chase is claimed to the sim peer and relayed
  to every viewer. Two AI-off copies got an `AiPursue` package that never runs, so never ends: the thief's own
  (put there by `reportCrime`) and each viewer's (put there by the relay). `Npc::activate` treats any pursuit
  as a pursuit of the player who clicks, which is right with one player.
- **Live state:** the thief's half is live. The bystander's half failed with a Lua error instead (one line on
  2026-12-13, "target must be a player"), because the browser shipped an old copy of `omw/ai.lua`. Finding
  420 (OT3-1827) synced that copy, so **the next engine bake would have switched this half on**.
- **Fix:** only the engine that runs the guard keeps the chase. A viewer ignores the relayed one, and
  `reportCrime` does not stack it on an AI-off copy; it still claims it. As the copy no longer remembers the
  chase, the claim itself is sent once per witness in ten seconds (nine items out of one barrel are nine
  crimes, and the server takes five claims a minute).
- **Proof:** Lua runner, the `finding 561` checks (5 failed first); the C++ line is checked by shape and by
  the syntax gate, not run. Scenario s1812, unrun. Needs an engine rebake. Plane OT3-1920.
