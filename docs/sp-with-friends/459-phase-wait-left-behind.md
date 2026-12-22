# 459: a returning player could be sent the dead: a wait left behind days ago counted as theirs

- **Where:** `server/src/core/worldstate.ts` (`awaitsPeerPhase`, the OT3-829 guard).
- **What:** a viewer who enters a cell gets none of its actor batches until the sim peer has applied that viewer's
  phase, with a 2 s limit for a peer that never answers. The start of the wait was kept per cell and phase key, and
  stayed when the viewer left before the answer. A phase key is a hash of the character's facts, so the same key comes
  back whenever somebody holds those facts again. That visit found the old start, read as "timed out" on its first
  frame, and the guard was off: the batches could hold actors who are dead or absent in that character's world.
- **Live:** `phase.peer_ack_timeout` fired three times in nine days, with `waitedMs` of 262519868, 451593536 and
  714113608 (3 to 8 days). None was a real 2 s timeout. What those three viewers saw is not in the log.
- **Reproduce:** leave a cell (or close the tab) in the moment after entering it, then come back later with the same
  quest state.
- **Who:** anyone returning to such a cell, alone or with friends. **Severity:** low (rare, and it lasts until the
  peer's answer, normally well under a second).
- **Fix:** a wait nobody has asked about for 10 s belongs to a viewer who left. It starts again, and other stale
  waits of that cell are dropped.
- **Proof:** `server/test/phaseack.test.ts`, "finding 459": the returning player was sent the actor they had killed
  before the fix and is not after it; a peer that never answers still holds nobody longer than the limit. Needs a
  server rebuild. OT3-1869.
