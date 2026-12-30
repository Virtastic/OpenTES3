# 2517: arrows, potions and what lies on a trader's shelves were paid for and gone when the page went right after the trade

- **Where:** `server/src/core/worldstate.ts` (`settleDroppedBarter`, `goldInTrade`, `boughtUntold`), `server/src/server.ts` (`tradeGold`), `server/src/core/playerstate.ts` (`handleItemAcquired`).
- **What the player sees:** you buy three pieces of scrib jerky from Arrille and the window or the line is gone within a quarter of a second. When you are back the 17 gold are gone and there is no jerky.
- **Who:** everybody, alone too. **Severity:** medium, rare: it takes the end of the session within that quarter of a second after a purchase; the goods are the ordinary ones of every trader. Live has it too, since [1899](1899-half-a-trade-at-the-end-of-a-session.md).
- **Cause:** what a trader never runs out of stays in his stack as it is ([1960](1960-a-traders-shelf-is-empty-after-a-stranger.md)), so the page tells of no take, only of the trade and its price; the goods come with its next look at its pack. A thing off his
  shelf is told as taken and is on no record until then either. The server booked the price of a trade no pack had followed and not these goods.
- **Fix (OT3-3840):** the goods the trade names are booked with the price: those he always has, no more than he has, and those taken off his shelves in it; paid for by the same measure as in 1960; less what a take or a report has brought already, also one heard in the second before the trade (the page's look at its pack can come before the window's word). What was given in exchange counts as far as it arrived. A purchase of which only the price
  was heard and whose goods the server cannot tell is not booked at all, neither half. The server killed in that moment writes neither half.
- **Known limit:** the server killed in that moment, and a one-off bought in the same window: the one-off and the whole price are there, the goods he always has are not. An even exchange (no gold either way) cut in that moment is not settled, as before.
- **Left for after 1 January (OT3-3841, old):** a trade cut off at its first message and said again by the page that comes back is not followed up to its pack, so a second end right after leaves it half done.
- **Seen:** s2364, part 189901, on 26 December, before the fix.
- **Proof:** `server/test/everyplace1500.test.ts` "2517" (23 cases on a real server). Not played with the fix. **Needs:** server only (peer image).
