# 900: goods stored on a pack animal were thrown away after two in-game days

- **Where:** `server/src/core/worldstate.ts` (`containerOpen`, the 24 h restock and the fixed-stock restock).
- **What:** what a player put on the pack rat bought from Rerlas Mon was gone when they opened its pack two in-game
  days later (about an hour and a half of play). Anything that was in the pack from the start came back three days
  after it was taken out.
- **Cause:** every live actor has a purse, so the share window opens the same kind of row as a shop's. The shop rules
  ran on it: goods players "sold in" are marked at one restock and deleted at the next (OT3-367), and first-seen stock
  returns after 72 hours (OT3-640).
- **Live:** no case seen in 216 hours of log, but the deletion is logged at debug level only, so it would not show.
- **Reproduce:** `server/test/packanimal-stock.test.ts`: load the animal, let the world clock pass 24 hours twice,
  open it again.
- **Who:** anyone with a pack rat. **Severity:** high (stored goods lost).
- **Fix:** the shop rules run only on actors the content files place. An animal bought or summoned is placed at
  runtime, and no script in Morrowind, Tribunal or Bloodmoon places a working trader that way (checked against the
  three ESMs).
- **Not covered here:** hired content companions such as Calvus Horatius. Their packs are finding 740's, which keeps
  them on the character and out of the restock.
- **Proof:** the test failed before (the pack was empty on day 2) and passes after; the merchant restock, fixed stock
  and purse tests pass unchanged. Goods already lost are not restored. Not played in a browser. Server rebuild.
