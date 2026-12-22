# 484: HR_LostBanner wants all four shields, and one left on a body was lost for good

- **Where:** `server/tools/quest-items.mjs` (which items count as quest items).
- **What:** the step wants four of an item that exists four times, one on each of four guards. Their AI Fight is 30, so
  each fight is the player's own (OT3-269) and its body goes at the player's next load of the cell. A player who died to
  the next guard, or walked out before looting, could never get that shield again: the guard stays dead for them.
- **Why it slipped through:** quest items are paid straight into the pack at the kill (OT3-337) to prevent exactly this,
  but only items with at most three copies counted, and this one has four.
- **Reproduce:** take the quest, kill one guard, leave without looting, come back. The body is gone.
- **Who:** every character on the quest, alone or in a party. **Severity:** medium (one Redoran quest, cannot be finished).
- **Fix:** an item is also a quest item when a quest wants every copy of it, only bodies hold it, and each body holds one
  (the payment is one per body). In the retail data this adds exactly one id, `bonemold_tshield_hrlb`.
- **Side effect:** quest items are bound to their holder (OT3-178), so the shield the quest gives back cannot be sold.
- **Proof:** `server/test/questitems.test.ts` "finding 484" and, on the retail data, `server/test/guildhouseplans.test.ts`
  (both fail before, pass after). Not played. Needs the peer image rebuilt (it generates the table).
- **Not covered:** a body that holds several of a needed item (the hides of MV_OutcastAshlanders, 10 on one NPC, and of
  MV_InnocentAshlanders, 5 on each of two) had the same trap: finding 1140 keeps the body for six hours.
- **Characters already stuck** are not repaired.
- **Ticket:** OT3-1900.
