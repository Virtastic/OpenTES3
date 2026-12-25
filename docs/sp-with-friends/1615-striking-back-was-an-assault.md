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
- **Second step (23 December):** the simulator now asks the engine at the moment of the blow, the arrow or the spell (`mp.foughtAlready`),
  by the original's rule (`canCommitCrimeAgainst`). Four cases were wrong:
  - a guard on the way to arrest the player was struck: an assault here, none in the original. He has no fight yet, and only fights were
    asked for. It concerns the guards who do not respawn (49 of the 82 guard records); the others never had a private fight;
  - the same guard in the first 3 seconds after he has reached the player: his pursuit is over, but the arrest is still on its way to their
    page. A blow on the shared guard was no crime there already (OT3-1083); a blow that opened a private fight was one, for 40 gold;
  - a spell that struck back within the first second, because the simulator's own note came once a second;
  - somebody who only fought off an animal could be struck for free. The original calls that an assault.
  Also, a story actor whose own script turned them hostile (script classes off) counted as struck by the player. Nobody had struck them.
- **Another player's fight excuses nothing.** The original excuses a blow at anybody who is fighting a person. Taken word for word, a stranger
  could beat up a merchant whom somebody else had angered. So it must be the striker's own fight, their party's, or one with somebody of
  the world (`playersides.hpp`, `fightExcusesBlow`).
- **After a death:** whoever is killed by a witness, stands up beside them and strikes begins a new fight, and it is an assault. The death ended
  the old one (OT3-788).
- **Left as it is:** a witness's copy that has to be built a second time in one fight
  (the place was unloaded) forgets the crime it saw, and its death is no murder then.
- **Proof:** the Lua runner's "finding 1615" checks, `server/test/phasefork.test.ts`, `stewardcrowd.test.ts` (all fail without the fix),
  `playersides.test.ts` (whose fight counts), `friendlymatrix.test.ts` (the engine half, read in the source only). In a game: s2200
  passed on 98b03052f (25 December, first try, script classes on): the thief struck back at Arrille, a private fight opened, the bounty stayed
  at 1. Of the second step's cases (a guard on the way to arrest, a spell in the first second, an animal's fight) none was played. Before that s2200
  ran on 60271e3a and said FAIL, but its thief had died 1.6 s before the blow. It now strikes only in a live fight and does not judge a
  blow after a death. On 36aaf16f6 (24 December, s2200) it said FAIL again, bounty 1 to 41, and again it was no verdict: Arrille's scroll of
  cold killed the thief in the simulator 6 ms before the blow was played there, and the server reported the death only after it. The scenario
  now gives both players 240 more health and does not judge a blow within a second of a death. Finding 1616 passed in all three runs.
- **Known and left:** whoever dies in the same instant in which their own blow is on its way pays for an assault (40 gold).
- **Needs:** peer rebuild (Lua and C++), server; the same Lua is in the engine image. **Ticket:** OT3-2810.
