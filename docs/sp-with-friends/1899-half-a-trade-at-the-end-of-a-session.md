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
     price. Not yet a sale: a thing just taken and then sold comes back into the pack at such an end (finding 1500), and the price on top would make it worse.
  2. That holds whether the purse op had come or not.
  3. Not booked: a trade whose gold a declaration had shown just before it, and one whose character is already back in the world on another session.
  4. A trade of which no goods were heard is not settled at all. The same page, back on the line, says the rest, and its purse op is taken for that trade's.
  5. It is done at once when the merchant's cell has nothing under way: a second window that takes the character over reads the record in the same turn.
- **Fix, client (OT3-3131):** the numbers are looked at once a second, the pack four times. A trained skill could be told up to a quarter of a second before its price; now
  the pack is looked at in the same frame.
- **The other payments, by reading:** a spell (092), a fine (1440) and a repair go out with their gold; an enchanted thing in the frame its price is seen; a bribe's effect only at the end of the talk, after its
  gold; a trade between two players and a party fare are moved by the server in one write.
- **Known limits:**
  (a) A purchase of several things, cut between its own messages: the whole price is taken once one of them was heard. A closed page cannot do that, a dying line can.
  (b) A trade one part of which the server refused stays unsettled, as before (040).
  (c) A server killed within that quarter of a second.
  (e) Two trades before the first one's purse op and before any declaration (half a second, on a slow line): the first one's price is not booked.
  (f) A second window that takes over while an op of the merchant's cell is still under way: the record may go out before the price is booked.
  (d) A fee whose purse op came and whose service and gold did not: the merchant's purse keeps it; the player has lost nothing.
- **Proof:** `server/test/everyplace1500.test.ts` "1899: ..." and the Lua runner "finding 1899". Not played in a browser.
- **Needs:** the server image; an engine rebake for the trainer.
