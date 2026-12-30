# 2467: after a login a friend did not find Korst Wind-Eye in the Skaal village

- **Where:** `server/src/core/worldstate.ts` (`effectHome`, `relocateForOrder`), `server/src/phase/relocate.ts` (`refileMoves`), `server/src/server.ts` (at the login).
- **What the player notices:** two friends have fought off the siege of the village (`BM_SkaalAttack` 30). Korst stands outside and wants to be spoken to. One friend logs in again: for
  them he is nowhere, while the other still has him.
- **Who:** in the release build friends in one party, when both pages report the move of somebody who already stood away from home. **In the live version of 2026-12-09 everybody, alone
  too:** there a move is always filed where it is reported (played on that version's server code with test clients). **Severity:** high, main quest of Bloodmoon.
- **How to reproduce:** both at `BM_Draugr` 20, Korst goes from his hut to Lake Fjalding. At `BM_SkaalAttack` 30 `wereskaalScript` puts him into the village, and both pages report it from
  the lake's cell. B logs in again in the village (`s2240`).
- **Root cause:** a move is kept under the cell the person is placed in. The first report moved him for both friends. When the second came he stood at the lake for nobody any more, so no
  home was found, and the move was filed as if the lake's cell were his home. Each friend then had two facts, and which one a page was told went by their order in memory. A page that has
  him loaded does not need the home; one that has just logged in looks for him there, finds nobody and gives up without a word.
- **Fix (OT3-3463):** a move out of a cell the tables say a quest only brings the person to is filed under the cell they are placed in. The second report then says what is known already:
  no new fact, no new phase. Where the tables do not know the person or the cell, or the report names no other cell, all is as before.
- **Who already has wrong facts:** the old records of ten people are healed at the next login, without a staff command (`phase.moves_refiled` in the log): Korst Wind-Eye, Carnius
  Magius, Fons Beren, Sunel Hlas, Goval Ralen, Marena Gilnith, Karrod, Mehra Milo, Garding and Brallion. For each it was shown on records the live version's own server code wrote. The steps of the way are followed
  from what the home says to the last one, and that goes under the home; so Korst ends in the village and not at the lake again. A walk or a fight still marked at the login, somebody
  hidden at home and a record whose steps do not hang together are left alone; the next login looks again.
- **Mehra Milo (`A2_4_MiloGone`, main quest)** has two kinds of old record. If the move to Holamayan was reported while the player still stood in the Ministry, both steps are there and are
  healed as above. If the player was out already, the live version refused the report and only the prison is noted; then the login starts her script again
  ([1550](1550-the-stage-without-its-script.md)), and it moves her at the next change of cell. Both tried with test clients and the retail tables, not played. Garding (`HH_BeroSupport`)
  and Brallion (`TG_SS_GreedySlaver`) move by their own scripts, with the player beside them; both end at home. Besides Korst and Mehra nobody in a main quest has two scripted moves in a row.
  In play (`s2057` on e3469d9b, one run) the pages reported her flight about 95 ms before the server heard of the change of cell, so the record with both steps is probably the usual one.
- **Not shown:** the restart of `MoveMehra` in a real page. That the server asks for it at the login is tested, and so is what follows from the page's report, but the test sent that report itself.
  No old record has been healed in play or on real data yet.
- **Sinnammu Mirpal (`B2_AhemmusaSafe` 50, main quest) is not healed.** She walks to Ald Daedroth with the player, and a script sends her home after stage 50. An old record can leave her missing from
  her yurt after every login, and with both steps noted also from the shrine. Who is hurt: whoever still has `MG_WiseWoman` (Mages Guild) open then; its stages 30 and 80 are her own lines.
  - Read, not played: the main quest goes on. She has done her part in the shrine, and later lines ask only for the stage or whether she is dead.
  - Tried with test clients and the retail tables: the second step on the live version's server code, both kinds of old record on the mended server, and a new character there, who is right. The end of
    her walk was written into the record as the escort code files it, so the live version's code did not write that record whole; that is why she is not on the list.
  - Staff: [PLAYTEST-OPS.md](../PLAYTEST-OPS.md), "Characters stuck since before the Christmas release".
- **Who is not healed:** everybody else keeps the old record as it is, no better and no worse than in the live version. Of the people looked at these are Gidar Verothan, Gamin Girith,
  Sabinus Oranius and Apronia Alfena in Raven Rock: the live version never wrote down some of their steps, so the record does not always say where they belong. Staff: `/facts <player>`
  shows where the person was put last; `/facts <player> clear "<cell>" <ref> -- <reason>` takes a wrong entry away, and the person is then where the remaining one says, or at home.
  Not played. Aldam Berendus, Unel Lloran and the three guards: once their quest
  had switched them on, the live version wrote none of their moves down, so there is nothing to heal and they stand at home.
- **Way out without the fix:** go into his hut and come out again: he stands there within a second. It holds until the next login. Leaving the place and coming back, or a second login,
  does not help. Played in `s2240` on e3469d9b, 24 December, once each; not played on the live version.
- **Who else is moved on from a cell a quest had brought them to:** Carnius Magius (`CO_9`), the couple and the suitors of `MS_MatchMaker`, Karrod (`TR_Champion`), the people and guards of
  Raven Rock (`CO_12`, `CO_12a`, `CO_13`, `Colony_Update`). With the fix two friends' reports give one fact under the right home for all of them, at every step, and a new login finds
  them (`movedpeople2467.test.ts`, test clients with the tables of the retail files). Not played.
- **Proof:** `server/test/movedontwice2467.test.ts`, red without the fix except for its case on the healing function alone; `server/test/movedpeople2467.test.ts` for the others. A replay with the tables of the retail files gives one fact per
  friend, whichever page reports first. `s2240` on e3469d9b shows the cause in play: the reports came 4 ms apart, two facts each, B's login without him.
- **Played with the fix:** `s2240` on cafd3f71b, 24 December, 15:24 UTC, PASS: after B's login he stands there for both, one move record per friend, and his lines go on to `BM_SkaalAttack` 100 and
  `BM_Ceremony1` 20 (`rc-cafd3f71/z0korst3-on.out` 166 to 179). New characters only: the healing of old records did not run in it and is proven by tests alone.
- **Looked for in the live data,** 24 December, 21:15 UTC, on a copy, read only: none of the 54 characters has such a record, for any of the ten people on the list.
- **From a review, on ot3-january (not run yet):** should the healing itself fail on a record, that is logged (`phase.moves_refile_failed`), the login goes on and the next one tries again.
- **Needs:** a server (peer image) rebuild; no new table.
