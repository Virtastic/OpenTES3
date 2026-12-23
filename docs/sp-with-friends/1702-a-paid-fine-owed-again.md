# 1702: a fine just paid was owed again when a crime was reported at that moment

- **Where:** `server/src/core/quests.ts` `crime()` (a claim is counted from the total it was made on, `base`).
- **What:** the player pays a guard. In the same moment the simulator reports an assault or a theft of theirs. The server gets the payment
  right: what was not paid for stays owed. But the report, with the total from before the payment, reaches the page after it has paid.
  The page takes that total and claims it, naming it as its base. The server took a claim on a base above its own record as a fresh
  crime and wrote the whole total down.
- **Result:** fine 100, new crime 40: 140 owed instead of 40. The gold is gone and the 100 has to be paid again.
- **Who:** anyone who pays while the simulator still has something to report (a fight with the guards, a companion's fight), alone too.
  Rare: the two must cross within one trip over the line. **Severity:** medium (gold; with a high bounty, death on sight).
  Live build: has it.
- **Fix (OT3-2915):** a claim on another total than the record's, above or below, counts for what it changed since that total. The server also remembers the figure it answered with, so the page's next claim on that figure is counted from there.
- **Proof:** `finecrossed1702.test.ts` on a running server with a played simulator: the paid fine stays paid, a theft made in that
  moment is counted once (both fail before). Not played with two engines.
- **Needs:** server only. Related: 560 (the fine counted twice), 1440, 1534.
