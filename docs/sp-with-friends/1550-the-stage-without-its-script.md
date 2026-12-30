# 1550: the stage was in the journal, its script was gone, and it stayed so after the fix

- **Where:** `server/src/core/stuckrepair.ts` (`RUNS_WHILE`), the login repair of [942](942-characters-stuck-before-the-fixes.md).
- **What the player notices:** the journal says the step is done and nothing follows, whatever they do. The stronghold is never built. Aldam Berendus never
  gets his estate. Mehra Milo stays in her cell in the Ministry of Truth though she has said that she leaves, and the main quest waits for her in Holamayan.
- **Who:** characters who closed or lost the page within 5 seconds of such a line (1156), and friends who were credited with the stage before 466. Both are
  fixed for new cases (1156 needs the release's engine). **Severity:** high for each of them. How many is not known.
- **Root cause of what was left:** 466 and 1156 repair nobody, and the login repair knew four of the scripts.
- **Fix (OT3-2754):** at the login a script is started when the record proves that it must be running: the journal stands at a stage that only lines with this
  `StartScript` write, and the script stops only by moving that stage on. 22 more:

| Quest and stage | Script |
|---|---|
| HH, HR and HT_Stronghold 50, 90, 170, 270 (and `Stronghold` not past it) | the twelve builders |
| CO_Estate 40; CO_4 50, 60, 70; CO_9 10; CO_11 60, 70 before the colony is at 20 | the estate, the service, Carnius on the road, the guards |
| CO_12 10 or CO_12a 10; CO_13a 20; CO_8a 10 | the two assassins, the Nords' gear, the axe |
| HT_EddieAmulet 50, HT_EddieRing 50, MS_Natural 10 to 24 (1494), MS_EstateSale 70 | Fast Eddie, Gaenor, the dagger |
| EB_Unrequited 80, 95; EB_Bone from 20 on | Glathel, Eraldil, Jeanne's ghost |
| A1_2_AntabolisInformant 1 in the journal | the dreams of the Sixth House |
| A2_4_MiloGone 20 with Mehra Milo still in the prison | her way to Holamayan |

- **Left out,** because the script also stops by itself and the record then looks the same: DA_Boethiah 60 (the shrine after 20 days), IL_ProtectEntius 100,
  MS_JobHunt 1 and 20, Merc_Calvus, CO_10 100, B2_AhemmusaSafe, and all that act once and stop. For these see docs/PLAYTEST-OPS.md.
- **The number of the same line** was still missing where the script waits for one: [2547](2547-the-script-came-back-without-its-number.md).
- **A timer begins anew:** the days that had passed are not in the record.
- **Proof:** `server/test/lostscript1550.test.ts`. On the retail files, for every row: each line that writes the stage starts the script, and in 150 random lives of
  the script it never stops while the rule still holds. That test threw out my first rule for the assassins and for Mehra Milo. Read and tested, not played.
- **Needs:** server rebuild. The live build 8093645c has no login repair at all.
