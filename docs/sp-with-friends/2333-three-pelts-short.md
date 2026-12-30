# 2333: two lines thank for the same step with more or less of one thing, and the friend beside gets the least

- **Where:** `items` in `phase-quests.json` (`server/tools/scan-quests.mjs`), given by party credit.
- **State:** fixed, unbuilt, unproven (peer image with new phase tables). Ticket OT3-3382.
- **What happens:** Lassnr gives five snow bear pelts when his son lives, two when he is dead (BM_Tymvaul 100). Ranis Athrys gives four potions or two (MG_JoinUs 100). A friend
  who is credited with the step gets two, whatever the one who spoke got.
- **Who:** a friend on the same quest who lets the other speak. **Severity:** low. What they lose: three pelts, or two potions.
- **Counted:** over all lines of the three retail files these are the only two steps where the lines give a different number of one thing. Where they give different things, the step stays the friend's own to take
  (finding 504).
- **How it was found:** `outoforder2330.test.ts` (Lassnr: 4 plays); the potions by the count. Not played in a browser.
- **Fix (OT3-3382):** a different number is treated like a different thing (504): these two steps stay the friend's own. Lassnr and Ranis Athrys are where they were, the friend says their own line and gets what
  that line gives. The price: the friend is not moved on by the leader's talk at these two steps, as at the 65 others whose lines differ.
- **As before:** what the server gives back to the player who spoke, when their page was cut off before it could say so, is still the least of the two until the page says the number itself (finding 1161).
- **Proof:** `questscan.test.ts` (504), `questaudit-sides.test.ts` "finding 2333" (the retail files). Not played.
