# 1554: a kill whose script counts, pays or moves you, and you were gone before it could

- **Where:** `server/src/core/deathscene.ts` (`fx`, `onEffect`), `content-table.ts` (`deathDoesMore`), `killeffects.ts` (`reported`).
- **What the player notices.** A script reads its actor's death only when the fall has ended, 2 to 4 s after the last blow. Finding [1430](1430-the-kill-its-script-never-read.md)
  plays such a death again for whoever had left by then (a door, a Recall, a closed page), but only where the script writes a journal stage. Left out were the deaths that do something else:
  - **they count:** Karstaag's trolls, Helseth's assassins, the werewolves at the Skaal village, the Skaal's trackers, Aesliip's
    atronachs, the smugglers, the rieklings, Raven Rock's draugr and Nord raiders, the plague rats, the councillors of the Redoran and the Telvanni. One left too soon and the count stays short for good;
  - **they pay or move their killer:** Lord Dregas Volar. Whoever's page closed in those seconds comes back to Magas Volar, where he is dead for them: no door leads out, and
    neither the Crescent nor the way back to Tel Fyr came. Out by dying, a Recall or an Intervention; the blade is lost;
  - **they promote:** Sjoring Hard-Heart.
- **Who:** anybody, alone or with friends, script classes on or off. Rare. **Severity:** medium; for the one it hits a quest is lost.
- **Fix (OT3-2843):** these deaths are noted and played again in the same way: the body stands up on that one page, falls, and the script does the rest. No stage says that it has been read,
  so what the script does says it: the count, the item or the rank it gives, reported by the page. Without such a report a death watched for 8 s counts as read, as in 1430.
- **With finding [1553](1553-characters-short-of-a-count.md):** while such a death is still owed, the login repair leaves the count alone (Krish wants eight exactly, not nine).
- **Not covered:** actors a script placed (a werewolf's hunters): nothing is left to stand up; see [1555](1555-the-hunter-nobody-counted.md). Characters from before the release: only 1553's eight counts; for Volar
  staff give `daedric_crescent_unique` (`/give`).
- **Proof:** `server/test/deathscene1430.test.ts` (left too soon: once more, once; counted before they left: never; another global says nothing) and `lostscript1550.test.ts` (with 1553). Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
