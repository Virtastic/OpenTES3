# 1694: more than eight potions of a new recipe brewed at once were logged as items from nowhere

- **Where:** `server/src/core/itemsource.ts` `MINT_CREDIT_N`.
- **What:** a new recipe's first potions are explained by the record the server has just accepted (finding 399), but only
  eight of them. The alchemy window brews as many as its number says in one go.
- **Result:** 40 potions brewed at once left 32 "unexplained" in the staff's list. Nothing is taken from the player: the
  check only watches.
- **Who:** every alchemist who brews in numbers. **Severity:** low (a false mark; it would matter if the check were ever
  enforced). Live build: does not have finding 399's fix either, so there all of them are marked.
- **Fix (OT3-2822):** the count is as large as one report may name (1,000).
- **Proof:** `itemsource.test.ts` "finding 399" with 40 potions; fails before. Server only.
