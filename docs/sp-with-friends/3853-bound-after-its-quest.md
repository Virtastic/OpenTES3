# 3853: A quest item stayed bound after its quest was finished

**Where:** `server/src/core/binding.ts`; the tables from `server/tools/quest-items.mjs`. **Ticket:** OT3-3851.
**Severity:** medium, everyone. Reported by a player on 28 December 2026; the live log had two players at it.

**What.** The Engraved Ring of Healing after Fargoth had his answer, Nuccius's Cursed Ring, the key of the farm house: nobody could drop or sell them, for ever, only store them in a chest. In the original they are a thing like any other.

**Why.** An item a quest asks for, and one a quest gives, was bound by its name alone. Where the quest stands was never asked. The Bittercup is on the list of the artifacts as well.

**The mend.** The scan writes which quests a bound item belongs to (`boundQuests`). When every one of them is finished for this character (a finishing stage in the journal or its log), the item can be dropped and sold.
- Not begun or not finished: bound as before. Sold early, a main quest item would be bought by somebody else.
- Worth more than 500, on the list of the artifacts, or a reward of a shrine or the main quest: bound as before (OT3-410).
- The Bittercup: can be sold while its quest is not open, never laid down. Where it lies it asks whoever clicks it to drink (+20).
- A quest item players sold to a trader goes with whoever buys it. A trader never ran out of one before.
- Trades between players: as before.

**Proof.** `server/test/boundfree3853.test.ts` (the rule, the wire, the three games).
