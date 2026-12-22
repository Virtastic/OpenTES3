# 654: Once a cell's door rows were full, its other doors no longer swung for others

- **Where:** `server/src/core/worldstate.ts` (`door`).
- **What:** a cell stores at most 2000 door states. At the cap, a door without a row was neither stored
  nor passed on: it stayed shut on the other players' screens and for the sim peer. No honest cell has
  that many doors, but a modified client can fill the rows, and they are kept across restarts.
- **Severity:** medium. **Who is affected:** everyone in that cell. Not seen live.
- **Fix:** the oldest row makes room, and the swing is always passed on.
- **Proof:** `server/test/litterfair.test.ts`, second test (failed before the fix).
- **Needs:** server rebuild only. OT3-1955.
