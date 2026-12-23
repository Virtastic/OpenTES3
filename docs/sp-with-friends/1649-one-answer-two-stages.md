# 1649: my friend said "Follow me" to Malexa, and my own quest stood still for good

- **Where:** `server/tools/scan-quests.mjs` (`choicesAndChains`: `choices` in `phase-quests.json`), used by party credit (`creditMember` in
  `server/src/core/quests.ts`). A flaw of finding [094](094-party-credit-makes-dialogue-choice.md)'s table.
- **Ticket:** OT3-3425.
- **What the player sees:** two friends in a party find Malexa, whom the cultists hold (MV_CultistVictim 35). One says that they will lead her out. That one line
  writes 45 and at once 50. The friend beside them was given the 45 and refused the 50. In the original nobody ever stands at 45: Malexa says
  nothing new there, and Sason's thanks (200 gold, 5 standing with Redoran) ask for 50. Only her death still ended the quest for the friend.
- **Cause:** the table lists the stages that the answers to one question lead to, and credit never moves a friend from one of them to
  another. 45, 46 and 50 were one list, though 45 and 50 are one answer (46 is the "no"). And the 46 lies between them by its number: a stage of
  that kind is never passed over for a friend, so 50 was refused a second time as a gap.
- **Who:** every friend in a party beside the one who answers. **Severity:** high for that quest: it cannot be finished as it is meant to be.
- **How it was found:** the 477 other ways through the quests (`quest-plans.mjs --branches`), played by two friends of the quest model on the real server.
- **Count:** every answer in the three retail files that writes two stages held for two answers: three quests.
  - MV_CultistVictim 45 and 50: above.
  - MV_DeadTaxman 30 and 48 (the tax money is given back): the friend stood at 30, where Socucius Ergalla has no line. The murderer could still be
    found and named. The same rule mends it.
  - BM_Airship 75, 85 or 90, and 100: **left as it is.** 100 is an ending with a reward, and an ending chosen in a talk is each one's own (094). A
    friend at 90 is still offered Louis Beauchamp's question when they bring him their own amulet and journal, and is paid.
- **Fix:** two stages that one and the same answer writes are not a pick between them, and another answer's stage between the two is written instead of the
  second, not on the way to it (`alternatives`, as for the arms of one if/else, OT3-1463). The other answers are refused as before. A friend who had already
  agreed with Sason (40) now goes to 50 with whoever frees her, too; before, they had to ask her again themselves.
- **Since when:** not live, by reading: the live build refuses the 45 as a gap. Finding [471](471-gap-measured-off-the-stage-list.md), new with the
  Christmas build, credits a friend who stands where the writer stood.
- **Proof:** `server/test/oneanswer1649.test.ts`: the rule, and on the retail files the three quests through the server's credit code; red before.
  All tables of the three files were compared before and after. Not played in a browser.
- **Ships with:** a peer image build (the tables are made in it; no server code changed). No engine rebake.
