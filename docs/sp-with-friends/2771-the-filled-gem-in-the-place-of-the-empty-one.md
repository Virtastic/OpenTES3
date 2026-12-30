# 2771: a filled gem laid where an empty one had lain was taken for the chest's own

- **Where:** `server/src/persist/cellstore.ts` (`depositsOver`).
- **Who:** whoever keeps things in a chest or on a body that fills up or stands up again. **Severity:** low. Ticket OT3-3796. The live release has it.
- **What:** what a player has put somewhere stays when the place is filled again ([1721](1721-what-was-put-on-a-body-went-with-it.md)). It was told by the number of each kind alone. Where an
  empty soul gem had been taken and a filled one of the same kind laid later, the number was the same: it counted as the chest's own, and an empty one lay there afterwards. The same with a
  worn or half-charged thing.
- **Fix:** a stack with a soul, wear or charge that the place did not have at first is a player's, whatever the number. One that came with it stays its own.
- **Left as it is:** a plain thing in the place of an equal plain thing is still the same thing.
- **Proof:** `server/test/containeritemstates.test.ts`, one test more. Run, green, 27 December. Not played.
