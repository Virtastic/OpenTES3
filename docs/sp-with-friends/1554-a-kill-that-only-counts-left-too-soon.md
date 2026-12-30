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
- **Which death a report stands for** (added in review). The page sends a global once a second with the value it has by then, so two trolls felled by one spell are one report of 2; and one troll
  writes two globals. A count that overshoots is as bad as a short one: `trollsdead` 8, `krishcount` 9, `helsassdead` 3, `wereBdead` 3, `ratskilled` 10, `colonynord` 10, `huntercount` and `trackercount` 0 are
  asked for exactly. So a report closes as many deaths as the global moved by, each death counts once in each global, and those on the screen come first. A global that other
  scripts write too (`huntercount`, `trackercount`) is not taken as a death's word where the script has one of its own. A report the server
  refuses (a stranger's kill) closes nothing.
- **A report the last session could not send** comes with the next one. Nothing is played again in the first 20 s of a session (a full outbox takes 18.5 s to go out).
- **Back by the door in the same session (OT3-3443):** the page may read the death it kept by itself, and reports it a moment later. The server
  waits 10 s for that before it plays the death; after 3 s, as before, such a kill could count twice. See [1430](1430-the-kill-its-script-never-read.md).
- **With finding [1553](1553-characters-short-of-a-count.md):** while such a death is still owed, the login repair leaves the count alone (Krish wants eight exactly, not nine).
- **Not covered:** actors a script placed (a werewolf's hunters): nothing is left to stand up; see [1555](1555-the-hunter-nobody-counted.md). Characters from before the release: only 1553's eight counts; for Volar
  staff give `daedric_crescent_unique` (`/give`).
- **Proof:** `server/test/deathscene1430.test.ts` (left too soon: once more, once; counted before they left: never; another global says nothing; two in one report; a
  server restart before the report; a friend's credited kill), `killeffects.test.ts` (a refused report) and `lostscript1550.test.ts` (with 1553). Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
