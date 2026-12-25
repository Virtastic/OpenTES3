# 392: a stack consumed at the moment of a trade was duplicated

- **Where:** `server/src/core/trade.ts` (`execute`, `applied`, new `reclaim`); `openmw/files/data/scripts/mp/global.lua` `MP_TradeApply` (reports `short`).
- **What:** the server swaps from its saved count. A potion drunk, an arrow fired or a scroll read in
  the moment before the swap left the giver's engine short of what it was told to remove; it
  reported `short`, the server only logged `trade.short`, and the receiver kept every copy, one of
  which never existed.
- **Reproduce:** A offers all 3 of their healing potions to B, drinks one as B accepts. B gets 3,
  A drank 1: 4 potions from 3. Repeatable.
- **Who:** any two friends trading; an exploit. **Severity:** high (item duplication).
- **Fix:** the server remembers each giver's last swap until its `TradeApplied` ack. A `short`
  report for that trade id is taken back from the receiver as a server charge (`trade_short`,
  ledger row, `TradeApply` id 0 to their engine), at most what that swap gave of the record and
  what the receiver holds off any open trade table; reported once, ignored for other ids (letters).
  Option (a), blocking consumption while the trade card is open, was not taken: the card is a page
  panel, not a modal engine window, and the server fix covers every consumption path.
- **Proof:** `server/test/tradeconsumed.test.ts` (3 tests, failed before the fix). Server only:
  peer (tier2) rebuild; the global.lua edit is a comment. OT3-1767.
