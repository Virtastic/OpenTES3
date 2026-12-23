# 1922: a freed slave was a slave again at the next login

- **Where:** `server/src/core/stuckrepair.ts`, the rule for finding 640.
- **What:** on the live build the sale of a slave could get lost, so the login repair sets the slave to "bought" when the seller was paid and
  the slave knows nothing of it. It looked for the slave's own state only in the pit where slaves are sold. The state is kept under the cell
  the slave stands in and goes along with them. One who had been led away, or freed on the way, looked never paid for, and
  "bought, not freed" was written beside the "freed" that was there.
- **How to reproduce:** buy a slave from Savile Imayn, free them in another town, log out and in.
- **Who:** everybody who has freed one of the six away from the pit, on the live build or on this one. **Severity:** medium: the thanks and
  the freedom are taken back, and which of the two states the page ends with is chance.
- **Fix:** the rule asks for the slave's state in every cell.
- **Proof:** `server/test/stuckrepair942.test.ts` "finding 1922", failed before. Server rebuild only. Not played. The live build does not have this rule.
