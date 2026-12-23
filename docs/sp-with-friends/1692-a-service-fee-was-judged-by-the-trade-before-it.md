# 1692: a fee paid within 20 seconds of a trade was judged by that trade

- **Where:** `server/src/core/worldstate.ts` `merchantGold`; `openmw/files/data/scripts/mp/objects.lua` `onBarterClose`.
- **What:** the gold a merchant gains is compared with what the last trade with them said, for 20 seconds. The fee of a
  lesson, a spell, a repair or a trip arrives in the same way and was compared with it too.
- **Result:** after an even swap the fee was "more than was paid": refused and noted against the player, and the merchant's
  purse stayed short of it. On a slow line a fee that came before the sale's own report used that sale up, and then the sale
  was refused instead.
- **How to reproduce:** swap two things of equal price with a merchant who trains, and take a lesson within 20 seconds.
- **Who:** everyone who trades and buys a service in one visit. **Severity:** medium (no gold of the player is lost; the
  purse is wrong and an honest player is noted). Live build: has it.
- **Fix (OT3-2820):** the page says when the gold is a fee and not a trade's. A fee is held to the gold that left the
  player's pack, as before, and leaves the trade alone. The rule against an unpaid rise after an even swap (s161) stays.
- **Proof:** `merchant-gold.test.ts` "finding 1692" (fails before; the other 11 pass) and the Lua runner. Not played. Server
  and engine rebake; an old page with the new server behaves as before.
