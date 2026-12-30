# 1899: a trade whose session ended right after it was booked for the merchant and not for the player

- **Where:** `server/src/core/worldstate.ts` (`barterDone`, `settleDroppedBarter`, `merchantGold`), `server/src/server.ts` (`tradeGold`),
  `server/src/core/playerstate.ts`; for the trainer `openmw/files/data/scripts/mp/identity.lua`.
- **What:** the session ends in the moment after a purchase or a sale. The goods and the merchant's purse are booked; the player's gold is not. A buyer has
  the thing and the price, a seller has neither the thing nor the price.
- **Why:** the page tells the trade and its goods at once, and its gold only with the next declaration of its pack. The server settles the purse of such
  a trade itself (finding [040](040-tab-closed-mid-barter-or-after-training.md)), or has the purse op already, and nobody booked the other half. It also settled the purse of a trade of which no goods were ever heard.
- **Who:** everybody. **Severity:** high: gold out of nothing, and an honest seller's loss.
- **On the live server (8093645c):** the same code, by reading; not tried there. Its log of 14 to 23 December has no trade settled this way.
- **Fix, server (OT3-3131):**
  1. The server counts the declarations it accepted. A trade no declaration has followed when the session ends is booked on the character's record too: a purchase takes the
     price, a sale brings what the purse paid, and never more than what was seen sold can fetch.
  2. That holds whether the purse op had come or not.
  3. Not booked: a trade whose gold a declaration had shown just before it, and one whose character is already back in the world on another session.
  4. A trade of which no goods were heard is not settled at all. The same page, back on the line, says the rest, and its purse op is taken for that trade's.
  5. It is done at once when the merchant's cell has nothing under way: a second window that takes the character over reads the record in the same turn.
  6. (From the review.) A sale's price the page had reported as gained, its pack not told any more, was in the record already and is not booked again.
  7. (OT3-2586.) The same for a server that is killed in that quarter of a second: the coins stand in the character's row with the goods and are counted when it is read. Killed before the purse op, the merchant's
     purse stays as it was; the player's side is right. An end the server sees writes the row without them: it books them itself (point 1), and with both they counted twice (from the review).
- **Fix, client (OT3-3131):** the numbers are looked at once a second, the pack four times. A trained skill could be told up to a quarter of a second before its price; now
  the pack is looked at in the same frame.
- **The other payments, by reading:** a spell (092), a fine (1440) and a repair go out with their gold; an enchanted thing in the frame its price is seen; a bribe's effect only at the end of the talk, after its
  gold; a trade between two players and a party fare are moved by the server in one write.
- **Known limits:**
  (a) A purchase of several things, cut between its own messages: the whole price is taken once one of them was heard. A closed page cannot do that, a dying line can.
  (b) A trade one part of which the server refused stays unsettled, as before (040).
  (d) A fee whose purse op came and whose service and gold did not: the merchant's purse keeps it; the player has lost nothing.
- **Played on 26 December (s2364):** 189901 red: the price of goods the trader always has was booked, the goods were not: [2517](2517-paid-for-what-he-always-has.md). 189902: pack and gold right; the purse was read before the page had the server's figure, the scenario waits for it now.
- **Proof:** `server/test/everyplace1500.test.ts` "1899: ..." and the Lua runner "finding 1899".
- **Needs:** the server image; an engine rebake for the trainer.
