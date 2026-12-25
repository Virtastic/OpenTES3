# 1327: spell hits that nobody collects shut out every later spell

- **Where:** `openmw/apps/openmw/mwmp/puppets.cpp` (`recordMagicHit`), `mwmp/pagefight.hpp` (`keepNewest`). **Ticket:** OT3-2931.
- **Who:** somebody who casts a great deal in one session. **Severity:** low (high for whoever it hits, but very rare).
- **Live:** no. It comes with finding 1467.

## What

A spell of ours on a body the simulator rules waits in a queue until that body's `puppet.lua` takes it, within a frame. Since finding 1467 a hit is
also kept for a body that is not marked yet. If that body never gets its script (it stands on the page alone, or goes before the first pose), the hit
stays. The queue holds 256, and when it was full the newest hit was thrown away: from then on the player's magic would hurt nobody until the next login.

## Fix

The oldest hit goes, not the newest. A hit that has a taker is taken long before 256 others come.

## Proof

`hurtelsewhere1467.test.ts`, with the host compiler: after 300 hits the last 256 are there. Found by reading, not seen in any log, not played.
**Needs:** the engine.
