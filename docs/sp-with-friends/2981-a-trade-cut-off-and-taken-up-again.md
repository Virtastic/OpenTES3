# 2981: a trade cut off and said again by the page that came back was not followed to its pack

- **Where:** `server/src/core/worldstate.ts` (`settleDroppedBarter`, `takeUpCut`, `goldInTrade`), `server/src/core/playerstate.ts` (`handleItemAcquired`).
- **What the player sees:** you buy or sell, and the line drops in that moment: the server has heard of the trade and of nothing in it. The game comes back by itself and says the rest. If the session ends again before the next word about the pack (a quarter of a second or so), the next login has the thing bought and the gold as well,
  or neither the thing sold nor its price. Things a trader always has, paid for in that way, were gone with their price kept.
- **Who:** everybody, alone too. **Severity:** low, very rare: two ends of a session within 20 seconds, the second at once. Live has it too.
- **Cause:** the trade kept from the first session did not say whether a pack had shown it, nor what was bought. The second session took it up at its purse op only and noted nothing for the record to catch up on.
  Beside it, two places asked in two ways whether anything of a trade had been heard: an orderly end took any report of a gain for it, a killed server only an item that had moved.
- **Fix (OT3-3841):** the kept trade says so. The first message of its rest (a take of what was bought, a put of what was sold, or its purse op) makes it that session's own trade again, followed like any other. If the page has told its pack in the new session before that, the pack has the trade in it and nothing is booked beside it.
  What counts as heard is one mark for both kinds of end: an item of that trade that moved or was reported as gained.
- **Not changed:** a page that is gone has bought nothing and paid nothing; a trade is kept for 20 seconds.
- **Proof:** `server/test/everyplace1500.test.ts`, the 58 cases named 2981 (14 red on the old code). Not played. **Needs:** server only (peer image).
