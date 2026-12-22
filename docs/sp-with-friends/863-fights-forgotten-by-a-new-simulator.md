# 863. A new simulator forgot who was fighting whom, and a guard gave up an arrest

- **Where:** `server/src/core/worldstate.ts` (`replayFights`, `fightClaim`, `handOffActor`);
  `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorAI`), `companion.lua` (`chaseagain`).
- **Who is affected:** a player in a fight with an NPC they provoked (a taunt, a crime, a quest) when the
  simulator starts again. With several simulators (off today): a guard's chase at every handover.
- **Severity:** medium. Creatures and bandits attack again on sight. A townsperson or a quest opponent does not.
- **Ticket:** OT3-2136.

## Cause

The server knows whom each NPC fights. It said so to a new peer only when several were configured (finding 615);
"with one, a grant is a restarted engine, and what it does then is unchanged". What the restarted engine did was
forget the fight. The NPC stood down with the player still swinging. The engine spares whoever hits an NPC that is
fighting them; this one was not any more, so the next blow was an assault, with a bounty and the guards.

A guard's walk to an arrest (`ap`, package 6) was never said again to anyone. A guard who sees a player with a
large bounty sets out by itself, so only the chase over a small crime was lost.

## Fix

A cell that gets another engine is told the fights and the chases in it, with one or with several peers, when

- the engine is not the one that reported them (a cell that only slept keeps its own), and
- the player is in the world and near the cell. For a chase, they must still owe a fine.

If the player owes a fine the claim says `crime`, so paying it ends the fight or the chase, as it does with the
engine's own mark. An NPC that has noticed the player by itself keeps its one fight. With finding 862 the claim
waits for the NPC and for the player's body.

## Not kept

Fights between two NPCs, or an NPC and a creature: nobody can be blamed for them, and they start again on sight.

## Proof

- `server/test/peerfights.test.ts`: one peer dies, the next one hears the running fight, the fight and the chase of
  the player who owes a fine; not the calmed one, the one whose foe is far away, or the chase of a player who has
  paid. A cell that slept and woke under the same peer hears nothing. The first test fails without the fix.
- Lua runner "finding 863": one fight or chase, remembered for the fine, ended when it is paid.
- Not run with a real peer.

Needs the peer image (server and peer Lua).
