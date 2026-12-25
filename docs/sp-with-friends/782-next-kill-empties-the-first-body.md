# 782: another character's private kill of the same actor took the loot off the first killer's body

**Where:** `server/src/core/worldstate.ts` (`forkCorpseAnswered`). Plane OT3-2087.

**What a player sees.** They win a private fight and leave the body for a moment. Someone else wins their own private
fight with the same actor. The first player's body still lies there, but every take is refused.

**Who is affected:** anyone who shares a quest target with another character in the same hours: writ targets, House
councillors, the quest-enabled actors of finding 780. Medium.

**Cause.** The server kept one private body per actor. The next kill replaced it, with only the new killers on it.

**Fix.** What is left on each earlier killer's body goes along as their own copy (up to 64 earlier killers).

**Proof.** "finding 782" in `server/test/phasecopyloot.test.ts`. Not played in a harness.

**Needs:** a server rebuild (the peer image).
