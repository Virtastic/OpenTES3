# 1419: an opponent called off while the world simulation restarts attacked again

- **Where:** `server/src/core/scriptorders.ts` `handle`.
- **What:** the kept fight of finding 1378 ends when its script says `StopCombat`. The server heard that only if somebody could carry the
  order out: with no simulation holding the cell the order was dropped first (`no_holder`). A script says it once (Karrod yields).
- **What the player would have noticed:** they leave after the yield, come back, and he attacks again.
- **Who:** nobody yet: 1378 is not live. It takes a restart of the simulation in that very moment. **Severity:** low.
- **Fix:** the fight is over as soon as the script says so, whatever becomes of the order.
- **Proof:** "finding 1419" in `server/test/questfightleft1378.test.ts`, red before. Not played.
- **Needs:** a server rebuild. **Ticket:** OT3-2631.
