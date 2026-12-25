# 1290: a friend's time ran out, and your timed quest failed with theirs

- **Where:** `server/tools/scan-quests.mjs` (`clockStages`, phase-quests.json `clock`), `server/src/phase/effectcheck.ts`,
  `server/src/core/quests.ts` (`creditParty`).
- **Who:** two party members near each other on the same timed quest. Alone: not affected.
- **What:** every character has their own clock (OT3-1096), but a quest that failed because the WRITER's time was up was
  handed on like any other step:
  - **Race Against the Clock** (Bloodmoon, CO_9): five game hours or ten minutes to bring Falco's report to Carnius.
    `ColonyReportTimer` writes CO_9 100, "I have failed". The friend was moved to 100 as well, also from 50 (report
    delivered on time) before they had told Falco. His only line at 100 dismisses them and **expels them from the East
    Empire Company** (`PCExpell`), and the 1000 gold and the reputation are gone.
  - **The Ristaag** (BM_BearHunt1): `rolfScript` writes 105, "The Ristaag has failed", when it is morning for the
    character. A friend beside them for whom it was still night lost the hunt, and with it the Summon Bear spell of 100.
- **How to reproduce:** both take the report; one delivers it; the other rests five hours nearby. The journal of the one who
  delivered says they failed.
- **Severity:** high (a quest, and the standing in a faction).
- **Root cause:** finding 468 leaves a day timer's stage to the member's own timer, but counted only calendar words as a
  clock (this script also counts seconds) and skipped every script that hangs on an NPC.
- **Fix (OT3-2412):** `GetSecondsPassed` counts as a clock in a started script (in an NPC's it only paces a scene: MS_Performers 150); an **ending** that an NPC's script writes at an hour is marked
  `*` in the table and is never credited: each engine runs that script for its own character. An hour that only starts
  something (TR_Assassins 85, the assassins in Barenziah's rooms) is shared as before, so friends still fight them together.
- **Proof:** `questcredit.test.ts` "finding 1290" (failed before), `questaudit-mq.test.ts` over the retail files. Server only:
  peer image rebuild (it builds the tables too).
