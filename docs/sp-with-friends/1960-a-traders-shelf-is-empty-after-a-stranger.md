# 1960: what a trader always has in stock is gone for everybody once a stranger has bought it, for 24 game hours

- **Where:** `server/src/core/worldstate.ts` (`restockStock`, the merchant's shared row); decided in DECISIONS-V2 OT3-640.
- **What:** in the original a trader's restocking goods (a negative count in the file: arrows, potions, ingredients, soul gems)
  never run out: a sale leaves them as they are (`openmw/apps/openmw/mwgui/containeritemmodel.cpp`). Here a trader has one shelf
  for the whole world. What somebody buys is gone for everybody, and comes back 24 game hours later: 48 real minutes at time
  scale 30.
- **How to reproduce:** one player buys all of a restocking ingredient from a trader; another opens the shop.
- **Who:** everybody who shops where others shop. **Severity:** medium for shopping, none for quests (below). The more players,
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
- **Open, the maintainer's choice; nothing is changed.** (a) Leave it: goods stay scarce, 24 hours is this server's own rule. (b) A
  sale leaves restocking goods on the shelf, as in the original; what a thief lifts still comes back after 24 hours. (b) is a server
  change only. To check first with (b): goods bought and sold back for a gain, and what the anti-cheat counts at a shop.
- **Ticket:** OT3-3286. The live build 8093645c has the same rule.
