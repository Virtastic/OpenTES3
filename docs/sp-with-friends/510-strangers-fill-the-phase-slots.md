# 510: strangers' kills filled every phase slot, and the quest fight was refused

- **Where:** server `src/phase/budget.ts` (admission), `src/phase/facts.ts` (demand), `src/config.ts`.
- **What:** a character who killed or robbed someone has a world of their own, and the sim peer holds a
  limited number of those: 8 per cell and 60 in the whole world, first come first served. A private
  fight with a named NPC and an escort each need one more. In a busy town the strangers standing
  around had taken them all, so the questing character's first blow did nothing and they were told
  "too many stories unfolding here", for as long as nobody left.
- **Reproduce:** `server/test/crowdquests.test.ts`: 100 strangers in one cell, each of whom killed a
  different local, then one questing character strikes the quest's outlaw. Before: `phase.fork_capped
  why=budget`. A model on the retail tables (hub-weighted places, independent quest progress, 40 % of
  the players with a few kills in towns) refuses 40 % of new private fights at 100 players and all of
  them at 200; with this fix none at 400.
- **Who:** everybody, once a town is busy. **Severity:** high: a kill or escort quest cannot be done.
- **Fix:** a key has a rank by what the peer loses without it: 0 it only hides somebody, 1 a quest's own
  actor stands in it, 2 a private fight or escort runs in it. Slots are reserved by rank (`[phases]
  reservePerCell = 8`, `reservePerRegion = 20`, at most half of each cap) and waiters are served by
  rank first. The cell cap goes from 8 to 16, so strangers keep the 8 they had. Nobody who is admitted
  is pushed out.
- **Cost, measured** (`bots/fanout-bench.ts --phases N`, 100 players in one cell, 24 actors at 20 Hz):
  Node 334 ms/s with no phases, 421 with 8, 449 with 16, 502 with 24. The peer's own cost of a phase is
  a tag on the refs it hides; it was not measured here.
- **Proof:** the crowd test failed first; it and the four rule 4 tests in `phasebudget.test.ts` pass.
  Needs a server rebuild, no engine rebake. OT3-1856.
- **Open:** the world-wide cap is still the engine's 64 bits (finding 511).
