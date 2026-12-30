# 1558: the thing an errand sends the player for was not in the chest

- **Where:** `openmw/files/data/scripts/mp/outbox.lua` (does not keep it), `server/src/phase/stageenable.ts` (derives it now).
- **What the player notices.** Aengoth sends them for Anareren's devil tanto. The line that writes the step also puts the tanto into the chest. The connection was dead and the page was reloaded: the
  errand is in the journal, and the chest has no tanto. The line is not said a second time.
- **Which errands:** Anareren's tanto (TG_LootAldruhnMG 10), the vintage brandy (TG_VintageBrandy 10), the potion recipe (TG_CookbookAlchemy 10), Neminda's orders (HH_DisguisedArmor 10 and 11), the letter in
  J'zhirr's chest (EB_TradeSpy 30). Other lines put gifts into chests or packs in the same way (the silver longsword of the Puzzle Canal, Karrod's sword).
- **Who:** everybody. Rare, as finding 1556. **Severity:** medium to high for whoever it hits: that errand cannot be finished without staff.
- **Fix (OT3-2904, server):** as in finding 1556: for a step an earlier page left behind, the server writes what every line of that step puts into somebody else's pack or a chest. Not at a login: nobody can
  tell there a thing that never came from one that was taken since. If the page closed in the instant between the two reports on a live line, staff still have to give it.
- **What else such a line does, checked against all retail result texts that write a step.** Kept already: rewards, started scripts, script numbers, followers, factions, crimes, spells. Not kept, and left so
  because the quest goes on without it: a fight started or allowed (about 100 lines; the player has to strike first, which may cost a bounty), a change of disposition (about 950), reputation (208), things handed
  over that stay in the player's pack. Read only.
- **Proof:** `server/test/stageenable.test.ts` ("finding 1558") and `lostscript1550.test.ts` (the five errands in the retail tables). Not played.
- **For a friend who is credited with such a step:** finding [2589](2589-the-price-list-in-my-friends-chest.md).
- **Needs:** server rebuild only. In the live build 8093645c: yes.
