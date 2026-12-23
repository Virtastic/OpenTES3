# 2333: two lines thank for the same step with more or less of one thing, and the friend beside gets the least

- **Where:** `items` in `phase-quests.json` (`server/tools/scan-quests.mjs`), given by party credit.
- **State:** open, not mended. Ticket OT3-3382.
- **What happens:** Lassnr gives five snow bear pelts when his son lives, two when he is dead (BM_Tymvaul 100). Ranis Athrys gives four potions or two (MG_JoinUs 100). A friend
  who is credited with the step gets two, whatever the one who spoke got.
- **Who:** a friend on the same quest who lets the other speak. **Severity:** low. What they lose: three pelts, or two potions.
- **Counted:** over all lines of the three retail files these are the only two steps where the lines give a different number of one thing. Where they give different things, the step stays the friend's own to take
  (finding 504).
- **How it was found:** `outoforder2330.test.ts` (Lassnr: 4 plays); the potions by the count. Not played in a browser.
- **The cure, if wanted:** treat a different number like a different thing (504).
