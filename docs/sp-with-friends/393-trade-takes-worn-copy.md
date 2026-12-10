# 393: a trade or letter giving one of two copies took the worn one

- **Where:** `openmw/files/data/scripts/mp/global.lua` `MP_TradeApply`.
- **What:** removal walked the pack in order, so if the equipped copy came first, giving one of two
  swords took the one in hand and left the spare in the bag.
- **Reproduce:** wield an iron sword, carry a second, trade one away.
- **Who:** traders and mailers. **Severity:** low.
- **Fix:** unequipped copies are removed first, worn ones last.
  Open follow-up: the server's `moveStates` still hands over per-stack states head-first, so the
  receiver may get the worn copy's condition.
- **Proof:** Lua runner "finding 393" (2 checks, failed before the fix). Engine rebake. OT3-1769.
