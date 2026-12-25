# 969: the last duel took half of the next one with it

**Where:** `server/src/core/pvp-consent.ts` (`diedInDuel`, `end`). Plane OT3-2278.

**What a player sees.** You duel Bob, nobody dies, and after ten minutes the duel is over. You challenge Carl. While you two
fight, Bob dies to a rat, or logs out. From then on Carl can strike you and you cannot strike Carl. If Bob logged out,
you are also told that he left the duel, hours after it ended.

**Who is affected:** whoever duels twice in one evening, the first time without a winner. Rare. Low.

**Cause.** A duel that runs out stays in the server's list until one of the two dies, leaves or duels again. When that
happened to Bob, the server took Bob off the list and then "his partner", without looking whether the partner's entry was
still that duel.

**Fix.** The partner's entry goes only if it names the one who died or left. Nobody is told of a duel that was over.

**Proof.** `server/test/pvp-consent.test.ts`, "finding 969" (failed first). No scenario has run.

**Needs** a server rebuild.
