# 2772: a spent ring laid in a chest never charges up there

- **Where:** the chest's row on the server (`server/src/core/containerstates.ts`) and what the page writes at the opening
  (`openmw/files/data/scripts/mp/reconcile.lua`, `applyContainerStates`).
- **Who:** everyone who lays enchanted things away. **Severity:** low. Ticket OT3-3797. The live release has it.
- **What:** in the original a magic thing in a chest or on the floor gets its charge back while its place is loaded, and by every rest and wait. Online the row
  keeps the charge it was laid in with, and every opening writes that. A spent ring laid away for a week is a spent ring. In the pack it charges as always.
- **Open.** The row would have to remember when a stack was laid in, and give out what has come back since, up to the record's most. It changes the
  form of stored rows: advised together with the next work on `containerstates.ts`.
