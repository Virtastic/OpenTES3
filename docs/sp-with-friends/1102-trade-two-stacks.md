# 1102: with two stacks of one item, Lock offered both rows; the lists ended at the 60th stack

- **Where:** `openmw/files/data/scripts/mp/social.lua` (`MP_TradeState`, `MP_MailBox`), the trade card and the letter form
  in `play/index.html`.
- **What:** the trade card has a row for every stack of the pack. An item in the hand, or one more worn than the others, is a
  stack of its own, so a player with a dagger in hand and a spare one saw "Iron Dagger" twice. Type 1 in one row, press
  Set offer: now both rows say 1. Press Lock: 2 are offered and locked. The question before the swap does say "2 × Iron
  Dagger", which is the only warning. In the letter form the two rows write to one quantity: the last one typed counts.
  Both lists also ended at the 60th stack without a word, so a full pack had items that could not be given at all.
- **How to reproduce:** carry two of the same weapon, one in hand; trade with a friend; type 1, Set offer, Lock.
- **Who:** anybody who trades or sends one of several. **Severity:** high: it gives away more than was meant.
- **Root cause:** an offer names items, not stacks; the list was made of stacks.
- **Fix (OT3-2201):** one row per item with the total, made by one function for both lists, and no cut. An offer still
  holds 12 different items at most (the server's rule).
- **Proof:** the Lua runner (4 checks, 2 failing before) and `tradelockoffer.test.ts` (the 1102 test). In a browser: s2082, passed on `65b8c54f`, 24 December, 10:51 UTC (the lists past the 60th stack are not in it).
- **Ships with:** an engine rebake (the rows) and the page (the cut). No server change.
- **Still open:** which of the two daggers goes, the worn one or the spare, is finding 393's open point.
