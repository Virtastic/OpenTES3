# 709: an NPC a quest set down in its own cell, and then told to follow, did not

- **Where:** `server/src/phase/escort.ts` `start`, against findings [622](622-far-effect-on-a-quest-actor.md) and [763](763-npc-placed-in-its-cell-moved-for-everyone.md).
- **What:** Savile Imayn sells six slaves for 1000 gold each. Her line sets the slave down at the stairs of the same cellar
  (`PositionCell ... "Tel Aruhn, Underground"`) and sets `slaveStatus` to 2; `slavescript` then says `AiFollow Player`, once. The escort code took any
  NPC on record as moved within its own cell for one that is not there, and refused the order. The slave stood at the stairs and
  never followed. Before 622 the placing was dropped by the server, so there was no such record and the order went through (read, not run).
- **Who:** whoever buys a slave, with script classes on. **Severity:** high (1000 gold for nothing).
- **Fix:** such an NPC walks on from the place it was set down at, as one moved to another cell does.
- **Left:** left behind in its own cell, it is back at its first spot (as every walk that never left home), and follows again when its owner is near.
- **Proof:** `server/test/questmpplace763.test.ts`, last test, failed before (`escort_refused`). Needs a peer rebuild (server). Not played.
- **Ticket:** OT3-2275.
