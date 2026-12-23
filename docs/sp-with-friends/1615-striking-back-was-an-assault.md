# 1615: Striking back at somebody who had attacked you was your assault, and their death a murder

- **Where:** `openmw/files/data/scripts/mp/companion.lua` (the withheld blow), `combat.lua` (`requestFork`), `variants.lua` (`startFight`),
  `openmw/apps/openmw/mwmp/luabindings.cpp` (`mp.forkFirstBlow`), `server/src/phase/fork.ts` and `variants.ts`.
- **What:** somebody who lives in peace attacks a player: a witness of a theft, or whoever a taunt or a low disposition brought to it. The
  player strikes back. That first blow opens a private fight with a copy of them. The copy stands up new and fights nobody, and the blow is
  played on it once more, so it looked like the first blow of the day.
- **What it cost:** a bounty for assault, and for murder when they died. When it was a member of the player's own guild or House, the player was
  thrown out for it as well.
- **The original:** no assault on somebody who is in a fight already (`canCommitCrimeAgainst`), and no murder unless the dead had seen a crime of
  the player's (`actorKilled`).
- **Who:** everybody, alone or in a party. **Severity:** high (gold, rank).
- **How it was found:** by reading, for "one of ten strangers angers the steward". Not seen in a run.
- **Fix:** the simulator says with the request that the actor was fighting already. The copy keeps that for as long as it lives: no assault, and
  their death is a murder only if the original had seen a crime of this player's. They fight on whatever their script says.
- **Left as it is:** the simulator notes once a second who is in a fight. A spell that strikes back within that first second still counts as
  the player's. A blow or an arrow asks the actor itself and is right at once. A witness's copy that has to be built a second time in one fight
  (the place was unloaded) forgets the crime it saw, and its death is no murder then.
- **Proof:** the Lua runner's "finding 1615" checks, `server/test/phasefork.test.ts`, `stewardcrowd.test.ts` (all fail without the fix),
  `friendlymatrix.test.ts` (the engine half, read in the source only). Not played.
- **Needs:** peer rebuild (Lua and C++), server; the same Lua is in the engine image. **Ticket:** OT3-2810.
