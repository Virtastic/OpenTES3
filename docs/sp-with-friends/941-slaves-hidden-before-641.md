# 941: a slave somebody freed before finding 641 stayed hidden for everybody

- **Where:** `server/src/persist/cellstore.ts` (cell load), `server/src/core/content-table.ts` (`hidesAfterTalk`). Plane OT3-2197.
- **What:** until 641, "go free" could hide the slave in the shared row of the cell, for every player and for good. 641
  stopped new ones and left the saved ones. Slaves are finite, and three quests count or need them.
- **Who:** every player on a world that ran before 641. **Severity:** high where it happened. How often is unknown: the live
  build writes no log line for it.
- **Why it can be told for certain:** the script is a player's own (the sim peer's copy never leaves status 0), a player's
  hide has been their own fact since 651, and staff can only show a ref, not hide one. So a shared hide on such a slave is a
  leftover. The live build's tables compared with today's: 153 refs became per-character since, 146 of them slaves.
- **Fix:** when a cell loads, the shared hide of an object whose own script hides it after a conversation is dropped and
  the cell saved. Logged as `world.freed_slaves_shown` with the cell and the count. A second start finds nothing. Anything
  else that is hidden stays hidden.
- **The one who freed it** may see the slave once more, until their next cell change: their own `slaveStatus` is still 3,
  so the script hides it again, now for them alone (read in the script, not played).
- **Proof:** `server/test/hiddenslave941.test.ts` failed first (a stranger met neither slave); two starts, a killed slave, a
  quest crate and an unlisted object beside them. Server rebuild only. Not played.
