# 902: a sale the server refused was logged as an item from nowhere

- **Where:** `server/src/core/worldstate.ts` (`containerOp`, the reply to a refused put).
- **What:** when the server refuses a sale or a deposit, the player's game puts the item back into the pack. The next
  two pack declarations show the count fall and rise again, and nothing explained the rise, so it was logged as
  `item.unexplained_increase` against an honest player. Finding 059 fixed the same for refused drops.
- **Live, 2026-12-21 18:45 UTC, Arrille's:** a player sold ten kinds of item, among them the tax record
  (`bk_seydaneentaxrecord`). The record is a quest item, which is never sold into a shop's shared stock (OT3-178), so
  that one sale was refused and the record came back. It was logged 12 seconds later.
- **What the player notices:** nothing from the log line; it only observes. It is one more false alarm in the way of
  ever enforcing the check.
- **Severity:** low.
- **Fix:** the refusal credits the return, up to what the server's own record held when the sale arrived.
- **Proof:** `server/test/refusedsale902.test.ts`: logged before, not after; three more copies from nowhere still show.
  Server rebuild. OT3-2123.
