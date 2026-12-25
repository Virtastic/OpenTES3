# 483: a kill target that is due again stayed a corpse for the player waiting beside it

- **Where:** `server/src/core/worldstate.ts`, `liveDeaths`.
- **What:** a quest's kill target killed by a stranger stands again two game hours later (OT3-270, OT3-511). The server
  judged that only when it sent somebody the cell's state. A player already standing there, on the same writ or
  bounty, saw a corpse until somebody else came in.
- **Reproduce:** two players at one target with AI Fight 80 or more; one kills it; the other waits. Nothing happens.
- **Who:** strangers on the same quest. 45 kill targets of the guild and house lines use this shared fight.
- **Severity:** medium: walking out and back in worked around it, but nothing says so.
- **Fix:** the sim-peer pass judges due story resets in every cell a player stands in. Only story resets: their killers
  keep them dead by their own fact. Every other corpse keeps the cell-entry rule, as in vanilla.
- **Proof:** `server/test/phasefork.test.ts` "finding 483 wired" (times out before, passes after; an ordinary bandit in the
  same cell is left alone). Not played yet. Needs a server rebuild.
- **Ticket:** OT3-1884.
