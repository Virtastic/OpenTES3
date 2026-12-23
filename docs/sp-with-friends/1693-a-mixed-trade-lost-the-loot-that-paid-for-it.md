# 1693: selling and buying in one trade, the loot was lost when the thing bought was refused

- **Where:** `openmw/files/data/scripts/mp/objects.lua` `barterSettle`.
- **What:** when somebody else was faster and an item of a trade is refused, the page works out the gold to give back. It
  took one price for both sides and never gave back more than the gold that was paid on top.
- **Result:** loot sold for 3,000 and a dagger bought for 3,200 in one trade cost 200 gold on top. The dagger was refused:
  the player got 200 back, and the loot was gone. The other way round, the merchant's purse was changed by more than the
  trade had said, which the server refuses and notes.
- **How to reproduce:** two players with one merchant put the same single item in their trade; the second also sells loot in
  it, and confirms after the first.
- **Who:** friends at one merchant, and everybody at a busy one. **Severity:** high (loot worth thousands). Live build: has it.
- **Fix (OT3-2821):** the merchant's margin is worked out from the whole trade, dearer when buying and cheaper when selling,
  and the refused items are priced with it. A trade refused whole is undone exactly. The purse never moves further than the
  trade said. Trades of one side only are settled as before.
- **Limit:** the page knows the total and the items' values, not each price, so in a mixed trade the refund is close, not
  exact. In the example it is near 3,200.
- **Proof:** Lua runner, three "finding 1693" checks. Not played with two people. Engine rebake.
