# 975: both duellists fell, and one paid for it

**Where:** `server/src/core/pvp-consent.ts` (`diedInDuel`). Plane OT3-2346.

**What a player sees.** Two duellists kill each other in the same moment. One gets up as after any duel. The other, who is
named the winner, has the weakness of an ordinary death.

**Who is affected:** duellists, rarely. Low.

**Cause.** The first death ends the duel. The second one, a moment later, found no duel.

**Fix.** The server remembers for three seconds that somebody's opponent fell. A death of the winner within that time is a
duel death too. Leaving the game forgets it. The line that names the winner stays as it is.

**Proof.** `server/test/pvp-consent.test.ts`, "finding 975", failed first. No scenario has run.

**Needs** a server rebuild.
