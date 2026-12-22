# 917: an item sold by mistake at a busy trader could be gone minutes later

- **Where:** `server/src/core/worldstate.ts` (`expireSoldStock`, `noteSoldTaken`), `core/containerstates.ts`,
  `persist/cellstore.ts` (`soldOver`).
- **What:** a shop is one for everybody and clears out what players sold in: at a restock (every 24 game hours, 48 minutes)
  it drops what was over its own stock at the restock before too, so a sale can be bought back for at least one whole
  period. It remembered only WHICH items were over, not how many. Where others sell the same thing every day (iron
  daggers, bonemeal, empty soul gems at the trader of a starting town), a sale of a minute ago went with yesterday's.
- **How to reproduce:** somebody sells three steel longswords and a restock passes. A day later sell yours a moment before
  the next restock and open the shop again: all of them are gone. Your own look sets the restock off.
- **With it:** of several copies the ones with something in them went first: a filled soul gem just sold went, an old empty
  one stayed.
- **Who:** anyone who wants something back from a trader many use. The gold of the sale was kept, so nothing is lost for
  nothing; a unique find is. Quest items and bound artifacts are never sold into a shop, and never cleared.
  **Severity:** medium, more likely the more players there are. The live log does not record it.
- **Fix (OT3-2544):** the shop remembers how many were over, less what was bought since; the restock drops that many, the
  oldest first. A shop saved by an older server gives everything one more period.
- **Proof:** `buyback917.test.ts` (on the wire: yesterday's two are gone, the one just sold is there and is bought back;
  the counts; the soul gems), all three failed before. Not played.
- **Needs:** server rebuild only.
- **Also read, no defect found:** two customers after one item (the second is refused and gets the gold back), each
  character's own purse at a trader, the shop's own stock and its restock, a haggle, a stolen item bought honestly from
  another trader. A restock set off by one customer is not shown to another whose window is open: a purchase of
  something just cleared is refused and refunded.
- **After a rollback (OT3-2572):** the counts were first stored under the old name `soldSeen`, which the build before this
  release (8093645c) reads as a list. Going back to its images, it would have thrown at every restock of a trader with sold
  goods, each time somebody opened the shop. They are `soldOver` now, which that build does not know. Shown with its own
  `expireSoldStock`; `buyback917.test.ts` looks at the stored row (failed before).
