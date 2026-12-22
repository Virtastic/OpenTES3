# 093: Party credit made or flipped a friend's ending choice (Raven Rock's Falco or Carnius)

- **Where:** `server/src/core/quests.ts` (`creditParty`), `server/src/phase/effectcheck.ts` (`questFinishing`,
  `choiceStages`, from phase-quests.json `branches` and `globals`), `server/src/server.ts` (wiring).
- **What vanilla assumes:** one player makes each choice. CO_Choice ("Making a Choice") ends at 40 (side with Falco,
  `ColonySide` 1) or 50 (side with Carnius, `ColonySide` 2). Every later Raven Rock quest (CO_6..CO_13 vs CO_6a..CO_13a)
  filters on ColonySide.
- **What happened in multiplayer:** party credit moves a co-present member "only forward". 50 is above 40, so a member
  who had already sided with Falco was moved to 50 and given ColonySide 2 (finding 087's globals) when the friend beside
  them sided with Carnius: their Falco line was gone, Carnius's opened. A member still at 25 was put on Falco's side by
  the friend's 40 (40 is the stage right after 25). The comment in creditParty already named the gap ("exclusive
  branches ... indistinguishable").
- **How to reproduce:** two players in a party at Raven Rock, both at CO_Choice 25 (or B already at 40). A tells Carnius
  they side with him (50). B's journal reads 50 and B's ColonySide is 2.
- **Who:** any party doing Raven Rock together where the friends choose differently, or one chooses first.
- **Severity:** medium (a whole expansion quest line switched for the member, for good).
- **Fix (unbaked; OT3-1543):** the server now loads each quest's finishing stages. A finishing stage that sets a story
  global to a value another finishing stage sets differently is a choice (retail: CO_Choice 40/50, CO_4 100/110's
  ColonyService). Party credit never credits a choice stage, and never moves a member from one ending to another
  (CO_7's brawl endings, which all set the same value, are still shared by a friend who was there and has not ended it).
  The member is paid as a helper (quest.party_credit_choice).
- **Not covered:** a choice with no global to tell it apart (BM_WolfGiver 110/120, two finishing stages) is still
  credited to a member who has not finished; a member who has finished keeps theirs. Lead for a later pass: per-quest
  data on which endings are choices.
- **Proof:** `server/test/questcredit.test.ts` "party credit never makes or flips a choice between endings (finding
  093)" fails on the old code; questcredit, effectcheck, helperrewards pass; tsc clean.
- **Needs:** a peer (tier2) rebuild. No engine rebake.
