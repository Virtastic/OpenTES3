# 910: Fargoth's 300 gold in the stump cost the player 300 of their own

- **Where:** `server/src/core/worldstate.ts` (`prePut`, `containerOp`).
- **What:** when a quest's script puts something into a container the player's game already knows, the player's engine
  reports it as a put, marked as the script's. The server takes every put off its record of the pack the moment it
  arrives (so that nothing can be traded away meanwhile) and gives it back only when the put is refused. The script's
  put was recognised and answered "ok", so nothing was given back.
- **Result:** Fargoth's lookout script hides 300 gold, a journeyman's lockpick and a ring in the stump. Whoever had
  looked into the stump before lost up to 300 gold (and a lockpick) from the server's record. Their screen still showed
  it, and the next change of the pack repaired the record. Leaving before that lost the gold for good.
- **How to reproduce:** open the stump in Seyda Neen by day, take Hrisskar's job, watch Fargoth at night, then reload the
  page before picking anything up.
- **Who:** also Aryon's crate (Hortator's robe), Anareren's tanto, the silver longsword, the vintage brandy, the potion
  recipe, J'zhirr's chest, the claw fang: only where the player holds the same item. **Severity:** high for the stump.
- **Fix (OT3-2342):** a put marked as a script's and recognised as the quest's own move gives back what was taken off.
- **Proof:** `server/test/questinventory.test.ts` "finding 910": 450 gold became 150 before the fix. All eleven containers
  that retail scripts fill or empty by name are in the scanner's tables, on which the recognition rests. Not played in a
  browser. Server rebuild.

**Game proof:** s2150 (not run by the harness yet). It needs the sim peer: lookoutScript's own line hides a lockpick in the stump, and the
server must still have the player's.
