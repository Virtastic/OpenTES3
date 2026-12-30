# 2868: a friend who is behind on a quest read its name in the data files

- **Where:** `server/src/core/quests.ts` (`creditMember`), the line `srv.party.quest_behind`.
- **What:** "Your party moved further along a quest you are behind on (MS_Performers)." It is the one line that tells a friend why a step did not
  come to them, and it named the quest by its number in the game's files. The journal calls it "A Star is Born".
- **Who:** every party in which one is two or more steps behind. **Severity:** low, but it is the only explanation there is.
- **Fix (OT3-3818):** the title from the server's table of quest names; a quest without a title gets the sentence without one.
- **Proof:** `questbehind2868.test.ts`: green. Not played. Live has it (read in `40fbfa0f6`).
- **Ships with:** the server image alone (an older page shows the English sentence it is sent).
