# 503: a journal stage nothing in the game writes counted as a step the friend had skipped

- **Where:** `server/src/core/quests.ts` `stagesBetween`, `server/tools/scan-quests.mjs`, `server/src/phase/effectcheck.ts`.
- **What:** `[rules] partyCredit = "adjacent"` (the default) refuses a member when a stage lies between theirs and the one
  written. The quest's stage list holds 213 journal records that no dialogue line and no script that runs ever writes.
  Finding 471 measures from where the writer stood, so two friends in step no longer meet them. One case is left: a
  writer who never had the quest proves nothing about the stages between, and there the list decides.
- **For example:** two friends clear Hassour, only one was sent. The other tells Tuls Valen that Dagoth Fovon is dead
  and writes TT_Hassour 100 at once. The friend at 10 was refused over 50, which only an abandoned script writes.
- **How wide:** six stages have a line for exactly this (TT_Hassour 100, TT_Mawia 100, TT_StAralor 100,
  A2_3_CorprusKiller 30, MV_OutcastAshlanders 100, EB_Invisible 140). Up to 41 more are written by a line with no test of
  its own quest, IL_RescuePilgrim 40 among them; how many of those can be reached without the quest was not checked.
- **Severity:** low. The friend can say the same line to the same person.
- **Fix (OT3-1988):** the scanner lists the stages nothing that runs writes (phase-quests.json `unwritten`), and they are
  never "between". A stage that is really played still is.
- **Proof:** `questcredit.test.ts` and `questscan.test.ts` "finding 503", both failed first on the code with 471 in it.
  On the retail data nothing but the new list changes. Not played. Needs the peer image (tables + server).
