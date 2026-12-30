# 2595: a quest target that fell while the line was silent counted as seen, and its script never read the death

- **Where:** `server/src/core/deathscene.ts` (`watch`, `onSpawnDeath`, new `clock`), `server/src/server.ts` (`silentFor`).
- **Seen:** not in a run; found by reading what becomes of a friend whose page goes as Almalexia falls (OT3-3545).
- **What:** finding [1430](1430-the-kill-its-script-never-read.md) notes the death of every actor whose own script writes a stage, counts or pays at its death, and
  plays it once more if the page left before the script could read it. The note was struck off after 8 s with the player in sight of the body.
  In sight is what the server thinks: a silent line keeps its player in the world for up to 50 s, or until the page signs in again. The page had
  never been told of the death, the note said "seen", and nothing played it again: dead for that character, without the step.
  A werewolf's hunter ([1555](1555-the-hunter-nobody-counted.md)) went off the list of the uncounted in the same way.
- **How to reproduce:** poison a writ's target or leave it to a summon, cut the line (without closing the page) before it falls, close the page
  20 s later, sign in again.
- **Who:** anybody, alone too, whose line is away for more than 8 s while the enemy falls to a poison, a summon, a companion or a friend's
  blow. A friend's step mostly comes by the party's credit all the same. **Severity:** high for the one it hits, rare.
- **Live and Christmas:** Christmas has the same lines (read). Live (8093645c) has no 1430 at all and loses every such death.
- **Fix:** the page has to be heard late enough in the 8 s (a page says something every 3 s at the least). If it falls silent before that, for 6 s
  or more, nothing is struck off. When the line speaks again, the page gets the death and the order to hide the body in one go, and the script
  of a hidden body does not run; so the server waits 10 s for the page's own word and then plays the death again. For an actor that a script
  placed, whose body is not hidden, the 8 s begin anew. If the session ends instead, the death is owed, as for a page that was closed.
- **A tab in the background** needs nothing: online the engine goes on there and reads the death.
- **Left as it is:**
  - Characters whose note was struck off in this way before the fix, except as below: for most scripts the record cannot tell them from
    somebody whose victim's script had a reason to write nothing, or who took the quest only afterwards. Staff can set the stage (`/quest set`).
  - A line that is silent for 4 to 6 s from the kill on and then speaks again: the hide may come before the animation has ended.
  - Whoever had no such quest, and was silent for 6 s right after the kill, sees the body stand up and fall once more.
- **Proof:** `server/test/deathscene1430.test.ts`, the cases "finding 2595". Not run, not played. Server image only.

## Second part: who was left without the step before the mend

- **Where:** `server/src/core/unreaddeaths.ts`, at the login; `sureDeaths` in `server/tools/scan-quests.mjs` (`sure` in `story-kills.json`).
- **What can be proved:** some scripts write their stage at every death, whatever else is true. Who killed such a one, has it dead and has never
  had that stage has a page that did not read the death. In the retail files, on the way of a quest: Dagoth Gares (`A2_2_6thHouse` 50, the main quest), Almalexia
  (`TR_SothaSil` 100, the end of Tribunal), Golena Sadri (`MS_Thief` 80), Gaenor when he comes back (`MS_Natural` 40), Gedna Relvel
  (`MS_CrimsonPlague` 150), Gavis Velas (`MS_Summoner` 30), Yngling Half-Troll (`B6_YnglingHort` 70) and Baro Egnatius (`CO_5` 200).
  The people of the Ashlander camps have such scripts too, but theirs is the only stage of its quest: nobody can stand before it, so none is opened.
  A stage that only ends its quest badly is left out: Svenja (`BM_MeadHall` 110) and the innocent of the Rite (`BM_WolfGiver` 120)
  carry `fails` in the table of the live release.
- **What it does:** it opens that one row again. The death is shown to the character once more when they are back in the place, and the
  victim's own script writes the stage and gives what it gives, as for a page that was closed in time. The server writes no stage, takes nothing away,
  and does it once for each such death.
- **Nor where the step would only take something:** Yngling from 50 on (his word is given), Gaenor's first death (he comes back), and Baro Egnatius from
  `CO_5` 60 on: the errand still pays there, and with 200 it is over. Found with the printed list below.
- **Baro Egnatius from 60 on needs a look by staff:** once they are paid (70, 80), the next errand asks for him alive or for 210, which only 200 leads
  to, and his script hides him from 70 on, so the death cannot be relied on to play. The log names them (`players.unread_deaths_by_hand`, with
  "report" and "apply"), nothing is written, and staff can set `CO_5` 210, **only at 70 or 80**: at 60 and 65 it would take the reward away for good,
  so wait until they are paid. A journal set by staff is left alone by this repair from then on: look first whether `players.unread_deaths`
  names the same character.
- **A small gift:** Golena Sadri's script puts her bow and five arrows on her body again.
- **Nothing is done** for anybody who had the stage at any time, is past it, is not on the quest, whose victim stands, whose journal staff have
  set, or whose victim a script had placed. The writs of the Morag Tong ask for their order first, so they are not among these.
- **Switch:** `[persist] unreadDeaths`: `"report"` (the default) writes one line to the log with their number (`players.unread_deaths`) and
  changes nothing; `"apply"` does it; `"off"` does not look. **`"apply"` changes stored characters: only with the maintainer's word**, after a
  look at what `"report"` lists, and with a backup.
- **Proof:** `server/test/unreaddeaths2595.test.ts` (7 tests, made-up characters). Written, not run; not played. A list was printed with the server's own code
  and the tables scanned from the retail files, one made-up character for each journal stage of each of these quests: "report" wrote nothing, "apply"
  changed the one row and nothing else, and a second login did nothing. Server and tables (peer image).
