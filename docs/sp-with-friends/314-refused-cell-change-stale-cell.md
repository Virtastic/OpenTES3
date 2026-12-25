# 314: a refused cell change paired the old cell with the new room's coordinates

- **Where:** server, `server/src/net/connection.ts` (`cellLoadRefused`, the move path).
- **What:** when the cell-load cap refused a cell change, the server kept the old cell while the client stood in the new room. Its next move frames (the new room's coordinates) were taken under the old cell, and the saved position put the character in the old room at the other room's coordinates.
- **Reproduce:** enter rooms past `cellLoadsPer10s` (two new rooms in 10 s with the cap at 1), walk a little, log out: the next login lands in the first room at the second room's coordinates (a wall, the void).
- **Who:** fast door users (a cached-room hop chain), anyone near the cap. **Severity:** medium.
- **Root cause:** the refusal changed the cell's answer but not the coordinates' one; the two halves of the saved spot came from different rooms.
- **Fix:** a refused change sets `player.cellRefusedTo`; the move path consumes and drops frames while it is set (the saved spot stays the last consistent one); any accepted cell change clears it.
- **Proof:** `server/test/cellloads.test.ts` "finding 314" (failed first: got 230,300 under the guild). Server only. OT3-1774.
