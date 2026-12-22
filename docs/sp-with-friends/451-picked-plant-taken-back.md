# 451: a flower the player picked was taken back out of the pack

**Where:** `server/src/core/worldstate.ts` `ContainerOpen` (the character's own roll of a plant) and `server/src/core/organic-loot.ts`.

**What:** the player picks a plant, the ingredient goes into the pack, and a moment later it is removed again with the
"take failed" notice.

**Evidence:**
- By the retail tables, 13% of first picks could end this way (mean over 23,955 placed plants with one levelled entry).
- Live, one certain case in nine days: 2026-12-20 17:00:32 UTC, `flora_bc_podplant_03`, one coda flower picked, the server's
  roll was empty, the flower was never credited. Of 146 logged rolls 85 could be paired with a pick, so the live rate is
  not well known; it looks lower than the tables' figure.

**Root cause:** most plants hold a levelled list with a chance of nothing. The player's engine rolls its copy when the cell
loads, and a pick moves the item at once. Since finding 137 the server then rolled that character's copy independently.
When that came up empty, or with fewer, the take was refused as `gone`.

**Fix (OT3-1886):** `claimedRoll`: what the opener's engine shows in the plant is that character's roll, if the record could
have given it: every entry is levelled, every item is in its lists, and there is no more of it than the entries hold.
Everything else keeps the server's roll: an empty plant (it may have regrown), a supply chest with fixed goods, a false claim.

**Trust:** a modified client can now always claim the best roll of a plant (a pearl in every kollop, where half have one).
Finding 137 had closed that. It cannot claim anything the plant's own list does not hold, nor pick it again before 30 days.

**Proof:** `server/test/plant-pick-kept.test.ts` (2 tests, one through the real tables and wire); both failed before the fix.
Not seen in a running game.

**Severity:** medium. **Who:** everyone who picks plants, alone or with friends. **Ships with:** a server (peer image) rebuild.
