# 1553: all of them dead, the count short, and nobody left to kill: characters from before 1552

- **Where:** `server/src/core/stuckrepair.ts` (`SHARED_OUT`), `server/src/core/deathscene.ts` (`to`).
- **What the player notices.** They killed Karstaag's trolls, Helseth's assassins or the werewolves of the attack on the Skaal together with a friend, all lie dead,
  and the quest does not go on ([1552](1552-trolls-shared-out-never-eight.md)). The fix of 1552 helps only with those who are still alive. The same stands for
  whoever left within the four seconds a death takes: finding [1430](1430-the-kill-its-script-never-read.md) plays a death again only where the
  data scan sees that the script writes a stage at the death. A stage behind a count it does not see.
- **Who:** parties of the live game (script classes off), and anybody who left at once. **Severity:** high for whom it hits; how many is not known (the live data was not read).
- **Fix (OT3-2790), at the login, by itself:** only where the character's own record has as many of them dead as the quest waits for, the quest stands at the stages where it
  waits, and the count is short.

| Count | Quest | What is put right |
|---|---|---|
| `trollsdead` 8 | BM_FrostGiant1 10 to 79 | the count; Krish reads it |
| `smugdead` 5 | BM_Smugglers 30 to 96 | the count; another script reads it |
| `riekkilled` 5 | BM_Beasts 10 to 29 | the count; the bear's script reads it |
| `draugrkilled` 3 | CO_3 10 to 59 | the count; a line reads it |
| `plaguestage` 7 | MS_CrimsonPlague 30 to 39 | the count; Nerile Andaren reads it |
| `helsassdead` 3 | TR_Assassins 85 (Tribunal's main quest) | see below |
| `werewolfdead` 7 | BM_SkaalAttack 10 to 19 (Bloodmoon's main quest) | see below |
| `deaddaedra` 10 | BM_Draugr 70 to 79 | see below |

- **The last three** write their stage in the dead ones' own script, so the full count alone helps nobody. The count is put one short and the last death is owed (finding 1430): when
  the player comes back to the place, that body stands up, falls and is hidden again, on their page only, and the script itself counts it and writes the stage, with
  all that belongs to it (Tharsten Heart-Fang goes, the guard falls).
- The ten atronachs are known by where they stand (Aesliip's caverns): the data scan does not list them among the quests' own refs. Found in review; the first version never acted on them.
- **`krishcount`** (a werewolf's side of the castle) was not repaired here; finding [2742](2742-krish-died-before-dulk-spoke.md) does it.
- **Not repaired:** the vampires of the clan war (they come back
  after 72 hours and can be killed again), 1552's list "not a count". Staff, for `krishcount`: `/quest set <player> BM_FrostGiant2 70 live`.
- **Proof:** `server/test/lostscript1550.test.ts` (the rules; on the retail files: who carries which script, how many are placed, who writes the stage) and
  `server/test/deathscene1430.test.ts` (the owed death goes out once). Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
