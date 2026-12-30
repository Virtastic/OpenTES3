# 2066: another one of what was sold, picked up from the world within the hour, was counted as a duplicate

- **Where:** `server/src/core/playerstate.ts` budgetInventory, `server/src/core/economy.ts`, `server/src/core/worldstate.ts` creditContentPickup.
- **What:** what a player sells, drops or puts away is remembered for an hour (OT3-513). When the next one of its kind appears in the pack
  from a source the server did not see, it counts as the old one declared again. A loose thing in the world is such a gain: the server
  grants it, once a character, but only the page says what it was, and the check never heard of the pickup. Findings 156 (bought) and
  157 (brewed) are the same gap elsewhere; both are in the live build, and the line still came.
- **Live, 2026-12-11 to 12-21:** `item.redeclared` 7 times, 3 players: dreugh wax, a basket, a skill book, a leaf, a guar hide, a potion, common
  shoes. For six the page had named a source (`client_credit`). Each had been sold or put away between some minutes and an hour before. That
  they were picked up is read from the place and from there being no container line, not seen. The shoes (`gold_fell`) are not explained.
- **How to reproduce:** sell a basket to Arrille; take another from a floor within the hour.
- **Who:** everybody who sells what they find. **Severity:** low today: the check only watches, nothing was refused. Under
  `[economy] redeclareCheck = "enforce"` the thing was refused and the account marked, and seven false counts stand in the evidence for that switch.
- **Fix (OT3-3178):** one granted pickup explains one gain of its kind for 30 s. On the page's word alone that goes up to 500 gold of base
  value, so a spoon picked up is no cover for a sold treasure; where the server's own table names the thing, there is no such limit.
- **Known limit:** a dear loose thing the table does not name is counted as before. Mended by [2511](2511-a-dear-thing-from-the-floor.md): the tables name them now.
- **Proof:** `server/test/pickupredeclare2066.test.ts`: on the real server under enforce (fails without the fix), the same with no pickup (refused as
  before), and the limits. No game ran.
- **Ships with:** the server.
