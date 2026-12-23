# 942: characters a fixed defect had left stuck stayed stuck

- **Where:** `server/src/core/stuckrepair.ts`, run at the login (`connection.ts`, `server.ts`), `[persist] stuckRepair`.
  Tables: `asked` in phase-quests.json, `killedOnce` in content-table.json. Plane OT3-2198.
- **What:** the fixes since 8093645c (the live build) stop new cases. Their notes say "characters already stuck are not
  repaired": the record of such a character still holds the damage, and no later play mends it.
- **Who:** characters that played before the release. **Severity:** high for each of them (a quest that cannot be ended).
  How many is unknown: the live log has 13.5 days and shows two party credits that can have left topics out (470), and no
  sign of the others.
- **Fix:** at the login, before anything is sent, the record is checked against the rules below. A rule is here only when
  no way of playing leads to that record. It writes only what the defect lost. The record then no longer matches, so each
  repair happens once. Log: `players.stuck_repair` with the character id and the finding numbers, no names. A record the
  rules cannot read is left alone and the login goes on (`players.stuck_repair_failed`).

| Finding | What proves it | What is written |
|---|---|---|
| 465 | `stones` is below the number of Skaal rituals at 100. Only the six stones write those, each with one count | the count; the next stone they stand by writes BM_Stones 80. BM_Beasts 105 (the bear died) is counted as well, which the original does not: with it a character whose bear is dead can still end the main quest. Left as it is; a choice for the maintainer |
| 466 | the journal stands at CO_1 50 or 310, MS_MatchMaker 90/100/110 or MS_Warlords_a 30, and the script every line of that stage starts does not run. It never stops there by itself | the script |
| 467 | TR_Champion 20 to 69 with KarrodFightStart 0: 70 needs it past 0, and only this script moves it | KarrodMovement, on the King |
| 469 | a script that gives orders without a name runs, and the NPC it was started on is not stored. One speaker starts each | that NPC |
| 470 | a stage that only topic lines write, and none of the topics it is asked under is known: whoever heard it knew one | the topics the stage hands on |
| 481 | Navil Ienith was hit or killed (his script placed Ranes then, once), Ranes was never killed and is not owed, and a quest still wants him | Ranes is owed, where Navil stands |
| 497 | a quest actor who stands up again in the original is dead for this character, with no time to stand up | the time: 72 game hours from now |
| 640 | Savile Imayn's record says the slave was sold, and the slave's says nobody's. No line sets it back | the slave is bought |
| 642 | more than one death of somebody who is placed once, cannot come back, and is asked for exactly once | one death |
| 1457 | MS_Adulterer 20, Taren Andoren alive, and his script does not know that it ever showed him (only then does he walk) | he is shown, and his walk begins when they come near |
| 1458 | BM_WildHunt 85 or 87 to 89, Hircine's script has not got to his question, and no aspect stands or is dead | he asks, or the chosen aspect comes |
| 1459 | BM_BearHunt2 10 to 29 with a tracker count of 0 or more (only that script writes the first), and the script does not know it | that it has counted |
| 1550 | a stage whose script runs for certain, and does not: 22 more scripts | the script |
| 1551 | a werewolf without the script that changes them, or with a dream's stage and a lower count of dreams (the last one: [1494](1494-taken-to-the-hunt-twice.md)) | the script; the count |
| 1551 | a werewolf without the script that changes them, or with a dream's stage and a lower count of dreams | the script; the count |
| 1553 | as many of a quest's enemies dead as it waits for, the quest at the stages where it waits, and the count short: eight counts | the count; where only the dead one's script writes the stage, the last death is played once more |
| 987 | see finding 1260 | the vampire's spells with their points, or Corprus |

- **Setting:** `"apply"` by default, `"report"` logs only, `"off"`. For the maintainer to confirm: it writes to stored characters.
- **Checked and left alone, 621:** the "unverified" mark a promotion of several ranks left. A rank with no cause at all gets the
  same mark, so the record cannot tell them apart. It goes at the next faction change.
- **Not repaired,** because a healthy character can look the same: see "Characters stuck since before the Christmas release" in
  `docs/PLAYTEST-OPS.md`, with what staff can do. World damage of the same kind: finding 941.
- **Proof:** `server/test/stuckrepair942.test.ts`: a stuck and healthy characters for every rule, all failing first; the
  names, places and sales checked against the retail files; one login each through a real server (report, apply, second
  login, disk). `questscan.test.ts` for `asked`. Retail tables: 2372 stages with `asked`, 125 actors in `killedOnce`, nothing
  else changed. Needs a server rebuild with its tables, no engine rebake. Not played.
