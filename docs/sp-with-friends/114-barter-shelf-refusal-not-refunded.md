# 114: a refused shelf purchase was taken back but never refunded

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`reportOwnedSources`, `barterSettleCheck`,
  `MP_ObjectTakeResult`).
- **What:** finding 113 reports a loose item bought off a merchant's shelf as an after-the-fact
  `ObjectTakeRequest`. When the server refused it (`gone`: someone else's world took it first), the copy was taken
  back out of the pack, but the take was not linked to the trade's purse. The merchant kept the gold, so the player
  lost both the item and its price. A crate purchase was already refunded (OT3-278, settleBarter).
- **Reproduce (by reading):** two friends buy the same shelf item from one merchant at the same moment; the loser's
  copy goes and the gold stays gone.
- **Who:** shoppers in a busy shop. **Severity:** low-medium (lost gold).
- **Root cause:** the shelf path used `pendingTakes`, which the barter settlement never waited on.
- **Fix (OT3-1573):** the take is registered on the trade's watch (`w.takes`); `barterSettleCheck` waits for it,
  and `MP_ObjectTakeResult` adds it to the trade's `moved` list (refused or not), so `settleBarter` refunds a
  refused one by the same rule as a crate take.
- **Neighbouring cells (113's other gap), decided:** the engine sells what the merchant owns in every loaded cell.
  An interior loads only its own cell. An ESM scan of all three masters finds **0** items owned by a merchant
  in a different exterior cell within 2 cells of where that merchant stands. Scanning the merchant's own cell
  therefore covers all retail stock. Not fixed, since nothing needs it.
- **Proof:** Lua runner, 2 new checks in the finding 113 block ("holds the settlement until its take is
  answered", "a refused one gives the player the gold back"); both fail on the old objects.lua. In play: s1553
  (OT3-1574).
