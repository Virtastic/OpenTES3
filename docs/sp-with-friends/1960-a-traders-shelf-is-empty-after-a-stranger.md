# 1960: what a trader always has in stock is gone for everybody once a stranger has bought it, for 24 game hours

- **Where:** `server/src/core/worldstate.ts` (`restockStock`, the merchant's shared row); decided in DECISIONS-V2 OT3-640.
- **What:** in the original a trader's restocking goods (a negative count in the file: arrows, potions, ingredients, soul gems)
  never run out: a sale leaves them as they are (`openmw/apps/openmw/mwgui/containeritemmodel.cpp`). Here a trader has one shelf
  for the whole world. What the buyer's page says it took is gone for everybody, and comes back 24 game hours later: 48 real minutes
  at time scale 30.
- **How often, by reading the code (24 December, not played): less than "every purchase".** The engine here does the same as the original: the Barter window leaves
  a stack that never runs out as it is, and the page reports a take only when the trader has less than before (`diffContainer` in `objects.lua`). So the ordinary
  purchase of arrows or jerky takes nothing off anybody's shelf. It does once the stack in the buyer's page is one the page has made anew from the server's list,
  which has no mark for "never runs out": after the shelf had been emptied (a thief, or a buyer in this same state) and filled again while the page was open, and with the
  goods of his levelled entries, which each page rolls for itself and then gets as the server has them.
  Which of the two a player meets how often is for s2300 to show.
- **How to reproduce:** a thief lifts all of a restocking ingredient; a day of the game later, with the shop open since, one player buys all of it; another opens the shop.
- **Who:** everybody who shops where others shop. **Severity:** low to medium for shopping, none for quests (below). The more players,
  the more often a shelf is empty.
- **No quest hangs on it.** Counted in the retail files, over every quest that can be played: 238 things are asked for that
  must be brought (gold and piles of more than three left out). 197 are with no trader. 38 also lie on the ground or in a chest, where every character has their own copy. 1 is
  also in other pockets. 2 are with a trader only (the Hlaalu land deed, the book of Sovngarde): both are quest things, which
  a trader keeps when one is sold. None depends on a restocking shelf alone.
- **Seen:** `server/bots/questthieves.ts`, real server, stand-in simulator: four strangers buy or lift first, then the player
  gets the four ingredients of MG_Flowers from that same trader or pocket after 24 game hours; with the strangers at the same
  moment or after, three or all four at once.
- **Counted over every quest with a trader's thing** (31 quests, 63 things that somebody alone can have): strangers first 15 at once, 33
  after 24 game hours, 15 after 72; at the same moment 40 at once, 23 later; strangers after 50 at once, 13 later. No quest was stopped.
- **Fix (OT3-3286, the maintainer's yes of 24 December), behind a switch that is off:** `[economy] restockingStays = true`: a purchase leaves what a trader always has on
  the shelf, for the buyer, for whoever has the shop open and for the next; the goods of his levelled entries too, and those of a trader who walks with a player (1764).
  - **A purchase** is what was bought in the Barter window, for something in return, and no more of it than that; also when the goods are heard a frame before
    the trade itself, or said again by the same page after a dead line. Anything else, a thief's hand above all, takes from the shelf as before, and that comes back after 24 game hours.
  - **What stays was paid for:** with gold or with goods; and no more than the shelf held. Nobody is refused anything: what was not paid for
    comes off the shelf until the day's restock, as before.
  - **One-of stock** is sold once and comes back after 72 hours, as before. Quest and bound things are never restocking goods.
  - **What players sold him** goes first and leaves with the buyer, one thing each, a filled soul gem with its soul. In the original it joins what never runs out.
  - **More than the shelf holds** nobody can buy; a refused purchase is paid back, as before. Two buyers at once both get it.
  - **The page or the server gone in the same second:** goods and gold are settled as finding [1899](1899-half-a-trade-at-the-end-of-a-session.md) says, and the shelf has as many as before.
    If the server is killed between the window's word and the goods, the shelf is short until the day's restock.
- **Bought and sold back:** a trader's first offer for a thing is never more than his first price for it. That is the first offer only: whoever haggles well can do better, in the original too.
- **Not part of it:** the crates and shelves a trader owns. Every character has their own copy of those.
- **Proof:** `server/test/shelfstays1960.test.ts`, "1960:" in `everyplace1500.test.ts`, `packrestock1764.test.ts`. Not run yet. **Not played.**
- **Needs:** a server rebuild. The live build 8093645c has the old rule.
