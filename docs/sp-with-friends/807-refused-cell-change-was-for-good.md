# 807: a refused cell change was refused for good

- **Where:** `server/src/net/connection.ts` (`handleCellChange`, `retryRefusedCell`, the move path).
- **What:** more than 8 new rooms or far cells in 10 seconds are refused, to protect the sim peer. The player's page has
  already loaded the new room and says so only once. The server and the sim peer kept the player in the old room: their
  moves were dropped, the NPCs around them stood frozen, and friends did not see them. Only the next door ended it.
- **Live:** no case in nine days (no `conn.cell_load_flood` line). Found by reading the code.
- **Reproduce:** `server/test/cellloads.test.ts`, "finding 807".
- **Who:** anyone past the cap, for example a very fast flight over cells that load slowly. **Severity:** low.
- **Fix:** the same change is taken as soon as the cap has room again, at the spot the player has reached by then. A cell
  change accepted before that ends it. The peer still loads no more than the cap allows.
- **Proof:** the test failed before (still in the old room after 10.5 s) and passes after, for a player who stands still, one
  who walks, and one who went back. The other three tests of the file pass. Server rebuild. OT3-2152.
