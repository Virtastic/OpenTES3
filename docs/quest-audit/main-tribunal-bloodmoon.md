# Quest audit: the presets `main`, `tribunal` and `bloodmoon` (OT3-1895, OT3-1063)

One row per plan of the quest matrix (`server/tools/quest-plans.mjs`, presets of `_qmrun.mjs`): 230 plans, generated from
the retail masters on 2026-12-22. Ids and stage numbers only. From 2026-12-22 on, a separate pass owns the Bloodmoon plans:
those rows are the state at hand-over, checked for finding 471 but not by the takeover replay (470).

**Read this first: "ok by test" is not a played quest.** It means the plan breaks none of the rules that
`server/test/questaudit-mq.test.ts` checks over every plan at once. **No plan was played for this audit.** What was ever
played in a browser is in the columns `solo` and `runs`.

## What the columns say

| column | question | "ok by test" means |
|---|---|---|
| solo | does one player get through? | not used here: "ok by run" = the matrix played every step (`seams`: some steps set by hooks); "part run" = a passing scenario names this quest, it need not play all of it; "needs a run" = neither, or the last matrix run stopped; "ok by replay" = still needs a run, but every step was replayed without a browser (below) |
| party | can a member who did not do a step go on? | every stage party credit hands on also hands on the scripts its line starts, the counts it raises and the topics its text gives, leaves the member's own day timers and scenes to the member, and never tells a friend in step to catch up (findings 465 to 468, 470, 471) |
| strangers | can others at another stage, or kills and thefts by strangers, take the step away? | each hostile speaker or target is phase-relevant or a quest's kill target, and guards who die for everyone have other speakers. Items: read, not tested here (loose items, chests and corpses are each character's own: OT3-165, OT3-82). "needs a run" = the last pair run (a second player one stage behind) stopped, or the row names what is not measured |
| relog | does the step survive a relog or a server restart? | its script runs on the player's own engine and the locals of its placed owner are kept with the character |

Other verdicts: "defect n, fixed" = finding n was shown by a failing test first and fixed (`docs/sp-with-friends/`); no fix
has run in a browser yet. "ok by reading" = judged from the scripts and the server code, no test. "own" in the reason
column = stages every member plays alone, by design (an answer, a sleep, the body, an own scene). "topic at n" / "gap at n" =
the stages where findings 470 and 471 stopped a friend before the fix.

**The takeover replay** (main and tribunal: the 161 of 163 plans that have steps; 537 steps). A friend, credited everything before it, takes over each talk step on the
retail dialogue. 267 steps were judged. 25 were not: the replay of the first player already left the plan there, so it said nothing about the
friend. They are judged since (OT3-2180): each is played alone by the friend who stayed, in `server/test/storytakeover.test.ts` or in s2057,
s2058 and s2060. No defect among them. Several ask for something of the friend's own, as in the original: standing with the speaker, a level,
gold, the item in hand. The other 245 steps are first talks (138, never credited) or no talk steps (107: scripts, places, hooks). Before the fix of 470 the friend lacked the topic at 28 steps, at 11 of them for
good; after it at 2, both offered by a greeting. This replays filters and results, not the engine.

**The row replay** (OT3-2532, `server/test/questrows.test.ts`): the 44 rows marked "ok by replay" (main quest side steps, the side quests of
Tribunal, the king's guard and Helseth's tasks) are played from their plans on the retail dialogue and the server's own party credit, three ways: one plays and the
friend stands beside them; the two take the steps in turn; the friend is away for one step (each in turn) and catches up while the first goes on.
All reach the end. It found one defect, finding 1005 (Ahnia, Dravil, Velyna Seran), fixed. Not seen by it: walks, fights, doors, scripts (their stages
are written as the plan says). In two plans steps shut each other out and are left out: MS_EstateSale 30, MS_MatchMaker 90 and 100.
The tr_, bm_ and co_ rows are played the same way against the wired server, with a friend who drops at each step: `tribunaldrops.test.ts`,
`bloodmoondrops.test.ts` (OT3-2547).

## Counts

| column | plans |
|---|---|
| solo | ok by run: 96, ok by replay: 44, needs a run: 45, part run: 44, not playable: 1 |
| party | ok by test: 141, defect, fixed: 79, ok by reading: 9, not playable: 1 |
| strangers | ok by test: 221, needs a run: 6, ok by reading: 2, not playable: 1 |
| relog | ok by test: 224, defect 469, fixed: 4, not playable: 1, ok by reading: 1 |

## The stories by two friends (s2057 to s2064, none has run yet)

Two friends in one party play the three main quests in order. What an engine does (fights, doors, placed or moved people, items, sleep, the
teleports) is done, plain talk in between is set by a hook. `server/test/storyplan.test.ts` replays every step for both on the retail
dialogue and the server's own party credit.

| scenario | what |
|---|---|
| s2057 | acts 1 and 2: the package for Caius to Moon-and-Star |
| s2058 | act 3: the Hortator and Nerevarine votes to Wraithguard |
| s2059 | Red Mountain, Dagoth Ur, the Heart, Azura |
| s2060 | Tribunal from the first assassin to the fabricants in the plaza |
| s2061 | Tribunal from Bamz-Amschend to Almalexia's death and Azura |
| s2062 | Bloodmoon from Fort Frostmoth to Korst's three signs |
| s2063 | the night of the Hunt, the maze, Hircine, the last gate |
| s2064 | Ignatius's robots (findings 472 and 473) |

**Tribunal's 14 TR_ plans with a friend gone at every step** (OT3-2547): `server/test/tribunaldrops.test.ts`, the same walk as
`bloodmoondrops.test.ts` (`bloodmoon.md`): the real server and the retail tables, no engine.

## Open

- `co_9` (party): read, and only a run can settle it. `ms_battlebots1` (how long the robots fight; findings 472 and 473): s2064 measures it, never run.
- Seven main plans with a stopped run on 11-23: `b6_uleshort` (solo), `b6_omanihort` (first player of the pair), and the second player of the pair in
  `a1_6_addhiranirrinformant`, `a2_1_kurapli_zallay`, `a2_4_miloprisonsafe`, `a1_sleepers_neldris`, `b3_zainabbride`.
  The causes found lie in the runner or in a kill waited for too briefly, not in a lost step; no run has confirmed the corrections.
- No matrix run of a Tribunal or a Bloodmoon plan is in the run logs kept on the build machine.
- The new scenarios s1741 to s1749 are pinned to the masters (`server/test/s1741plan.test.ts`) and have never run.
- Characters already stuck by the old behaviour (a count, a script, a topic or a credit lost before the fix) are not repaired.

- The four camps up to the naming (A2_1, A2_6, B1 to B4 and their errands): `careerdrops.test.ts` plays each for two players, together, with a
  login over each step, one late, and an hour after a stranger. All pass in the model of the client, B3_ZainabBride and
  A2_1_Kurapli_Zallay among them; the matrix runs named above are still to be repeated.

## Main quest and Morrowind side quests of the `main` preset (104)

| plan | stages | solo | party | strangers | relog | reason | runs |
|---|---|---|---|---|---|---|---|
| a1_6_addhiranirrinformant | 9 | ok by run | ok by test | needs a run | ok by test | own: 60 answer; the pair run of 11-23 stopped at 5, no pair run since: the runner stood too far away (OT3-934) | matrix seams 11-23, pair blocked@5 11-23; ran: s1101; unrun: s1750 |
| a1_11_zainsubaniinformant | 9 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 20 34 | matrix seams 11-27, pair seams 11-23; ran: s1103 |
| a1_2_antabolisinformant | 7 | ok by run | ok by test | ok by test | ok by test | own: 1 own scene | matrix seams 11-27, pair seams 11-23; ran: s391 s427 s493; unrun: s1706 |
| a1_v_vivecinformants | 3 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s1101 s1102 s1103; unrun: s1650 |
| a1_7huleeyainformant | 6 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; ran: s1101; unrun: s1650 |
| a1_4_muzgobinformant | 8 | ok by run | defect 470, fixed | ok by test | ok by test | topic at 12 20 | matrix seams 11-27, pair seams 11-23; ran: s1100 s1101; unrun: s1706 |
| b8_failed_nerevarine | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_11_zainsubanigift | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s1103 |
| a1_sleepers_drarayne | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a1_sleepers_llandras | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_sleepers_vireveri | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a2_1_kurapli_zallay | 3 | ok by run | ok by test | needs a run | ok by test | the pair run of 11-23 stopped at 50, no pair run since: the first player's kill had not stood up again for the second (2 game hours; OT3-933, the runner waits since) | matrix seams 11-23, pair blocked@50 11-23 |
| a2_4_miloprisonsafe | 1 | ok by run | defect 466, fixed | needs a run | ok by test | script at 100; one of the writers also gives a key; a copy lies in the prison office; the pair run of 11-23 stopped at 100, no pair run since: the runner taught the topic too late (OT3-935, corrected since) | matrix seams 11-23, pair blocked@100 11-23 |
| a2_4_milogone_books | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a2_3_corprus_vistha | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_sleepers_rararyn | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_sleepers_dravasa | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_sleepers_eralane | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a1_sleepers_neldris | 1 | ok by run | ok by test | needs a run | ok by test | the pair run of 11-23 stopped at 1, no pair run since: the first player's kill had not stood up again for the second (2 game hours; OT3-933, the runner waits since) | matrix seams 11-27, pair blocked@1 11-23 |
| a1_sleepers_daynasa | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_sleeperdreamer02 | 2 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a2_1_meetsulmatuul | 16 | ok by run | defect 470 471, fixed | ok by test | ok by test | topic at 42 60; gap at 20 | matrix seams 11-27, pair seams 11-23; ran: s1105 s492 s594; unrun: s1706 |
| a1_1_findspymaster | 10 | ok by run | defect 470, fixed | ok by test | ok by test | topic at 14 | matrix seams 11-23, pair seams 11-23; ran: s493 s590 s594; unrun: s1706 |
| a2_3_corpruskiller | 3 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 30 | matrix seams 11-23, pair seams 11-23 |
| a2_4_milocaiusgone | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b4_erabenimsunkill | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s214 |
| a1_sleepers_dralas | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_sleepers_vivyne | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a1_sleepers_nelmil | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a1_sleepers_alvura | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a1_sleepers_endris | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b1_unifyurshilaku | 7 | ok by run | defect 470, fixed | ok by test | ok by test | topic at 10 15 | matrix seams 11-23, pair seams 11-23; ran: s1106 s490; unrun: s1706 |
| b8_all_nerevarine | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; ran: s1106 s491 |
| a2_4_milo_hola_go | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b8_nibani_2_vivec | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; ran: s1106 s491 |
| a1_sleepers_relur | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| c3_destroydagoth | 4 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s849 s860 s963; last run not a pass: s1579 FAIL 12-05 s446 FLAKY 12-04 |
| a1_sleepersawake | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 50; own: 3 sleep | matrix seams 11-27, pair seams 11-23; ran: s1096 s1107 s1108 |
| a2_3_corpruscure | 13 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 46 | matrix seams 11-27, pair seams 11-23; ran: s1104 s1344 s492 |
| b4_killwarlovers | 10 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 41 50 | matrix seams 11-23, pair seams 11-23; ran: s1106; unrun: s1402 s1706 |
| a2_3_corprussafe | 2 | ok by run | defect 466, fixed | ok by test | ok by test | script at 100 | matrix seams 11-27, pair seams 11-23 |
| b1_urshilakukill | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a1_sleepers_assi | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a1_10_mehramilo | 5 | ok by run | defect 470, fixed | ok by test | ok by test | topic at 40; s1102 played two unrelated players to 50 by her own lines on 12-03 and 12-04; the second skips 10, nothing needs it | matrix seams 11-23, pair seams 11-23; ran: s1101 s1102; unrun: s1452 s1706 |
| b8_all_hortator | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; ran: s1106 s491 |
| b7_telvannihort | 3 | ok by run | ok by reading | ok by test | ok by test | robe only from the last councillor asked; no stage needs it | matrix seams 11-23, pair seams 11-23; ran: s1106; unrun: s1404 s1706 |
| b2_ahemmusasafe | 11 | ok by run | defect 466 470 471, fixed | ok by test | ok by test | script at 20 25 30 35 50; topic at 15; gap at 5 | matrix seams 11-27, pair seams 11-23; ran: s1106; unrun: s1400 s1706 |
| b2_ahemmusawalk | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b2_ahemmusakill | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b4_warloverkill | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b6_drenhortator | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s1182 |
| b7_telvannibook | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b6_ynglinghort | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 50 | matrix seams 11-23, pair seams 11-23; ran: s490; unrun: s1405 |
| b5_redoranhort | 3 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s1106; unrun: s1403 s1706 |
| b5_sarethihort | 3 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s490; unrun: s1403 |
| b5_ramoranhort | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 60 | matrix seams 11-27, pair seams 11-23; unrun: s1403 |
| b5_morvaynhort | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 60 | matrix seams 11-27, pair seams 11-23; unrun: s1403 |
| b5_llethrihort | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 60 | matrix seams 11-27, pair seams 11-23; unrun: s1403 |
| b7_theranahort | 3 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; unrun: s1404 |
| b7_gothrenhort | 4 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b7_baladashort | 3 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 50 | matrix seams 11-23, pair seams 11-23 |
| a2_6_incarnate | 24 | ok by run | defect 468, fixed | ok by test | ok by test | day timer: 3 | matrix seams 11-23, pair seams 11-23; ran: s1106 s490 s492; unrun: s1403 s1404 s1405 |
| b3_zainabbride | 15 | ok by run | defect 471, fixed | needs a run | ok by test | gap at 25; the pair run of 11-23 stopped at 20, no pair run since: the first player's kill had not stood up again for the second (2 game hours; OT3-933, the runner waits since) | matrix seams 11-23, pair blocked@20 11-23; ran: s1106; unrun: s1401 s1706 |
| a2_1_supplies2 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a2_6_hort-ledd | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a2_6_ane_teria | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b5_redoranbook | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a2_2_6thhouse | 13 | ok by run | defect 470 471, fixed | ok by test | ok by test | topic at 7; gap at 50 | matrix seams 11-27, pair seams 11-23; ran: s445 s492 s594 |
| a2_4_milogone | 14 | ok by run | defect 466 470, fixed | ok by test | ok by test | script at 20; topic at 40 44 49 | matrix seams 11-27, pair seams 11-23; ran: s1104 s1105 s1344 |
| b6_hlaaluhort | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; ran: s1106 s490; unrun: s1405 s1706 |
| b5_arobarhort | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 60 | matrix seams 11-27, pair seams 11-23; unrun: s1403 |
| b7_nelothhort | 3 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; unrun: s1404 |
| b7_drathahort | 5 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 60 | matrix seams 11-23, pair seams 11-23; unrun: s1404 |
| c0_act_c_expo | 1 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| a2_1_supplies | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a2_6_peakstar | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| a2_6_erur-dan | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b3_zainabkill | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b6_hlaalubook | 2 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b6_curiohort | 4 | ok by run | ok by reading | ok by test | ok by test | belt only from the last councillor asked; no stage needs it | matrix seams 11-23, pair seams 11-23; unrun: s1405 |
| b6_omanihort | 3 | ok by run | ok by test | ok by test | ok by test | the first player of the pair run of 11-23 stopped at 50, the second played it: the test character was killed at Dren's villa (OT3-909, the runner toughens it since) | matrix seams 11-23, pair seams 11-23; unrun: s1405 |
| b5_venimhort | 4 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s1180 s496; unrun: s1403 |
| b7_aryonhort | 4 | ok by run | defect 471, fixed | ok by test | ok by test | gap at 55 | matrix seams 11-23, pair seams 11-23; unrun: s1404 |
| b4_heartfire | 2 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; unrun: s1402 |
| b8_meetvivec | 11 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; ran: s1106 s491; unrun: s1706 |
| b2b_dutadalk | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| b8_backdoor1 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b8_backdoor2 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b8_backdoor3 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b8_backdoor4 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b8_backdoor5 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| b8_backdoor6 | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23 |
| a2_6_idrenie | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b6_uleshort | 3 | needs a run | ok by test | ok by test | ok by test | the solo run of 11-23 stopped at 50: the test character was killed at Dren's villa (OT3-909, the runner toughens it since) | matrix blocked@50 11-23, pair seams 11-23; unrun: s1405 |
| b6_berohort | 2 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-23, pair seams 11-23; ran: s1180 s490; unrun: s1405 |
| b2c_yenammu | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| cx_backpath | 8 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s660 |
| a2_6_conoon | 1 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |
| b4_waraxe | 2 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23; unrun: s1402 |
| c2_sunder | 1 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| a1_dreams | 4 | ok by run | ok by test | ok by test | ok by test | own: 1 sleep, 5 sleep, 10 sleep, 15 sleep | matrix seams 11-27, pair seams 11-23; ran: s1107 |
| b2a_kausi | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| c0_act_c | 10 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| b4_robe | 2 | ok by run | ok by test | ok by test | ok by test | all stages credited | matrix seams 11-27, pair seams 11-23 |

## Tribunal (59)

| plan | stages | solo | party | strangers | relog | reason | runs |
|---|---|---|---|---|---|---|---|
| tr08_hlaalu_hloggar_a | 2 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr08_hlaalu_berano_a | 2 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr08_hlaalu_hloggar | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_cluttercollector | 9 | ok by replay | ok by test | ok by test | ok by test | own: 100 answer, 90 answer, 80 answer | unrun: s1453 |
| tr05_people_ravani | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr08_hlaalu_ravani | 2 | not playable | not playable | not playable | not playable | no line or script writes its stages 1 and 5 (cut from the game); the plan has no step | - |
| tr08_hlaalu_berano | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr08_hlaalu_alen_a | 2 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_barbarianbook_b | 2 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr_missinghand_01 | 3 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| tr_missinghand_02 | 5 | needs a run | ok by test | ok by test | ok by test | own: 100 answer, 110 answer | unrun: s1450 |
| ms_barbarianbookc | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_crimsonplague | 17 | ok by replay | defect 470 471, fixed | ok by test | ok by test | topic at 120; gap at 80 110 | unrun: s1453 |
| tr08_hlaalu_alen | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | unrun: s1452 |
| merc_calvus_quit | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_barbarianbook | 10 | ok by replay | ok by test | ok by test | ok by test | own: 110 answer | unrun: s1453 |
| ms_armor_crafter | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_bouncer_galms | 1 | needs a run | ok by reading | ok by reading | ok by reading | one line of one speaker writes 50 and two locals the friend lacks; the friend can ask the same speaker; the plan has no step | - |
| tr09_journalist | 15 | ok by replay | defect 470 471, fixed | ok by test | ok by test | topic at 30; gap at 70; own: 100 answer, 110 answer; the friend sees the attack through the shared fight; the script stays with the speaker | unrun: s1452 |
| ms_battlebots2 | 3 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_battlebots1 | 8 | ok by replay | defect 472, fixed | needs a run | ok by test | own: 100 answer; the bet is the speaker's local and stays with who bet; declining it (90) is each player's own ending (finding 473); strangers: the fight counts for the better alone only if it ends within 2 minutes (estimate 70 to 120 s) | unrun: s1453 |
| tr_killgoblins | 8 | part run | defect 470, fixed | ok by test | ok by test | topic at 30 40 | ran: s713; unrun: s1451 s1741 s1749 |
| ms_scrollsales | 7 | ok by replay | defect 467 470, fixed | ok by test | defect 469, fixed | topic at 100; own: 30 own scene; script on its NPC from 30 | unrun: s1453 |
| ms_blackdart_b | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_estatesale | 10 | ok by replay | defect 471, fixed | ok by test | ok by test | gap at 50; own: 90 answer, 60 answer, 70 answer | unrun: s1453 |
| ms_warlords_a | 5 | ok by replay | defect 466 468 471, fixed | ok by test | ok by test | script at 30; gap at 40; day timer: 35 | - |
| ms_matchmaker | 14 | ok by replay | defect 466 468 471, fixed | ok by test | ok by test | script at 90 100 110; gap at 50 80 120; own: 200 answer; day timer: 118 | unrun: s1453 |
| ms_performers | 8 | ok by replay | ok by reading | ok by test | ok by test | own: 30, sent on the stage (finding 2588); 100 answer; 120 gives its amulet in some answers only: the member's own reward | unrun: s1453 |
| tr_shrinedead | 12 | part run | defect 471, fixed | ok by test | ok by test | gap at 100 | ran: s715; unrun: s1451 |
| tr08_hlaalu_a | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_adulterer | 11 | part run | defect 471, fixed | ok by test | ok by test | gap at 110 160; the walk is the scene's own state (finding 396) | ran: s661; unrun: s1453 |
| tr_mazedband | 12 | part run | defect 470 471, fixed | ok by test | ok by test | topic at 50 53 55; gap at 40 70 | ran: s1552 s716 s717; last run not a pass: s1569 FAIL 12-05; unrun: s1451 |
| tr09_gee-pop | 2 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr_showpower | 12 | part run | defect 471, fixed | ok by test | ok by test | gap at 90; 95 turns only the writer's sky | ran: s717 s719; unrun: s1451 |
| tr_assassins | 11 | needs a run | defect 470, fixed | ok by test | ok by test | topic at 60 70 | unrun: s1741 s1742 |
| ms_blackdart | 10 | ok by replay | defect 471, fixed | ok by test | ok by test | gap at 100 | unrun: s1453 |
| tr_dbattack | 7 | part run | defect 470 471, fixed | ok by test | ok by test | topic at 100; gap at 50; own: 10 sleep, 20 sleep, 60 own scene | ran: s725 s728 s977; unrun: s1460 s1464 |
| tr05_people | 4 | ok by replay | ok by test | ok by test | ok by test | all stages credited | unrun: s1452 |
| tr06_temple | 3 | ok by replay | ok by test | ok by test | ok by test | all stages credited | unrun: s1452 |
| tr08_hlaalu | 12 | ok by replay | ok by test | ok by test | ok by test | all stages credited | unrun: s1452 |
| ms_warlords | 13 | ok by replay | ok by test | ok by test | ok by test | own: 200 answer | unrun: s1453 |
| merc_calvus | 4 | ok by replay | defect 467, fixed | ok by test | ok by test | own: 1 own scene, 11 own scene | - |
| ms_summoner | 4 | ok by replay | ok by test | ok by test | ok by test | all stages credited | unrun: s1453 |
| tr09_granny | 2 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr_champion | 10 | part run | defect 467 471, fixed | ok by test | defect 469, fixed | gap at 60; own: 20 own scene; script on its NPC from 20 80 | ran: s714 s760; unrun: s1741 s1742 s1748 |
| tr_sothasil | 6 | part run | ok by test | ok by test | ok by test | own: 20 own scene | ran: s1552 s716 s718; unrun: s1702 |
| tr_mhattack | 8 | needs a run | ok by test | ok by test | ok by test | all stages credited | last run not a pass: s1569 FAIL 12-05; unrun: s1452 |
| tr07_guard | 6 | ok by replay | ok by test | ok by test | ok by test | all stages credited | unrun: s1452 |
| ms_badpets | 4 | ok by replay | ok by reading | ok by test | ok by test | the pets already sold count for the seller only | unrun: s1453 s1684 |
| ms_bouncer | 12 | ok by replay | defect 471, fixed | ok by test | ok by test | gap at 110 | unrun: s1453 |
| ms_holyelf | 13 | ok by replay | defect 471, fixed | ok by test | ok by test | gap at 100; own: 110 answer, 130 answer, 150 answer; the check it starts only hides two who already left | unrun: s1453 |
| ms_jobhunt | 4 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s1555; unrun: s1453 |
| tr09_varis | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| ms_natural | 4 | ok by replay | defect 466 468 471, fixed | ok by test | ok by test | script at 10; gap at 20 40; day timer: 25 | unrun: s1453 |
| tr_dbhunt | 3 | part run | ok by reading | ok by test | ok by test | the last words can be heard again by the friend | ran: s712 |
| ms_museum | 1 | ok by replay | ok by test | ok by test | ok by test | all stages credited | - |
| tr_blade | 17 | needs a run | defect 470 471, fixed | ok by test | ok by test | topic at 35 50 70; gap at 60 | unrun: s1450 s1454 |
| ms_thief | 9 | ok by replay | defect 466 470 471, fixed | ok by test | ok by test | script at 30; topic at 90; gap at 80 | unrun: s1453 |
| tr_bamz | 7 | part run | defect 471, fixed | ok by test | ok by test | gap at 50; 50 is written by each player's own script near the fight, dead or alive; findings 180 and 181 cover the leftovers | ran: s714 s717 s760; unrun: s1741 s1742 s1748 |

## Bloodmoon (67)

| plan | stages | solo | party | strangers | relog | reason | runs |
|---|---|---|---|---|---|---|---|
| bm_cursedcaptain_a | 1 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_lycanthropycure | 2 | needs a run | ok by test | ok by test | ok by test | own: 20 body | - |
| bm_cursedcaptain | 5 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_womanscorned | 7 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_retribution | 8 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_skaalattack | 9 | part run | defect 471, fixed | ok by test | ok by test | gap at 30; own: 95 body, 105 body | ran: s1221 s723 s724; last run not a pass: s1575 FAIL 12-05; unrun: s1462 s1464 |
| bm_brodirgrove | 8 | needs a run | ok by test | ok by test | ok by test | all stages credited | unrun: s1745 |
| bm_frostgiant1 | 13 | needs a run | defect 471, fixed | ok by test | ok by test | gap at 30 85 | unrun: s1744 |
| bm_frostgiant2 | 4 | needs a run | defect 471, fixed | ok by test | ok by test | gap at 70; own: 10 body, 100 body, 100 own scene | unrun: s1744 |
| bm_bloodskal01 | 1 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_wolfgiver_a | 1 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| colony_update | 7 | part run | defect 468, fixed | ok by test | ok by test | day timer: 10 20 30 40 50 60 70 | ran: s1341 |
| bm_cariusgone | 7 | part run | defect 471, fixed | ok by test | ok by test | gap at 30 | ran: s720 s721 s722; unrun: s1744 |
| bm_missionary | 10 | needs a run | defect 466, fixed | ok by test | ok by test | script at 130 | - |
| bm_meadhall_a | 1 | needs a run | ok by reading | ok by test | ok by test | only stage 10, never credited: each member hears it | unrun: s1746 |
| bm_meadhall_b | 2 | needs a run | ok by test | ok by test | ok by test | all stages credited | unrun: s1746 |
| bm_meadhall_c | 2 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_smugglers | 16 | part run | defect 466 471, fixed | ok by test | ok by test | script at 10; gap at 40 65 97 | ran: s720; unrun: s1743 |
| bm_moonsugar | 8 | needs a run | ok by reading | ok by test | ok by test | the sword at 100 is only for the guild's member | - |
| bm_airship_a | 2 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_ceremony1 | 4 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s1221 s724; unrun: s1462 |
| bm_ceremony2 | 4 | part run | ok by test | ok by test | ok by test | own: 10 body, 100 body, 100 own scene | ran: s1221 s724; unrun: s1462 s1464 |
| bm_bearhunt1 | 15 | part run | defect 471, fixed | ok by test | ok by test | gap at 40 | ran: s1221; unrun: s1462 s1744 |
| bm_bearhunt2 | 4 | needs a run | ok by test | ok by test | ok by test | own: 10 body, 100 body, 100 own scene | unrun: s1462 s1464 |
| bm_wolfgiver | 13 | needs a run | defect 467, fixed | ok by test | ok by test | own: 30 own scene, 110 own scene | unrun: s1463 s1465 |
| bm_airship_c | 2 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_meadhall | 10 | needs a run | ok by test | ok by test | defect 469, fixed | script on its NPC from 40 | unrun: s1746 |
| bm_furarmor | 3 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| bm_wildhunt | 29 | part run | defect 466 471, fixed | ok by test | ok by test | script at 30; gap at 44 50 66 92; own: 20 sleep, 25 body, 15 own scene, 20 own scene, 25 own scene, 100 own scene | ran: s1578 s725 s726; unrun: s1461 |
| bm_tymvaul | 8 | needs a run | ok by test | ok by test | ok by test | all stages credited | unrun: s1745 |
| bm_airship | 12 | needs a run | defect 471, fixed | ok by test | ok by test | gap at 85; own: 100 answer | - |
| bm_sadseer | 9 | needs a run | defect 471, fixed | ok by test | ok by test | gap at 100 | - |
| bm_rumors | 3 | part run | ok by test | ok by reading | ok by test | all stages credited | ran: s1267 |
| bm_morale | 15 | needs a run | defect 471, fixed | ok by test | ok by test | gap at 200; who had a drink is kept per member and soldier; no stage reads the friend's | unrun: s1743 |
| bm_ingmar | 9 | needs a run | ok by test | ok by test | defect 469, fixed | own: 20 answer; script on its NPC from 45 60 | - |
| bm_falmer | 7 | needs a run | ok by test | ok by test | ok by test | all stages credited | unrun: s1745 |
| bm_stones | 13 | part run | defect 465, fixed | ok by test | ok by test | count at 60 62 64 66 68 70 | ran: s721 s722 s729; unrun: s1747 |
| bm_draugr | 15 | part run | defect 471, fixed | ok by test | ok by test | gap at 80 90 | ran: s723; last run not a pass: s1575 FAIL 12-05; unrun: s1745 |
| bm_beasts | 7 | part run | defect 465, fixed | ok by test | ok by test | count at 100 | ran: s729; unrun: s1747 |
| co_choice | 4 | part run | ok by test | ok by test | ok by test | own: 40 answer, 50 answer | ran: s1142 s1220 s1341; unrun: s1417 |
| co_estate | 6 | part run | defect 467, fixed | ok by test | ok by test | own: 40 own scene; 50 also names the house built; that is the owner's | ran: s1142; unrun: s1418 s1460 |
| bm_trial | 13 | part run | ok by test | ok by test | ok by test | own: 100 answer, 105 answer | ran: s722; unrun: s1745 s1746 |
| bm_water | 5 | part run | defect 465, fixed | ok by test | ok by test | count at 100 | ran: s721 s729; unrun: s1747 |
| bm_earth | 6 | part run | defect 465, fixed | ok by test | ok by test | count at 100 | ran: s729; unrun: s1747 |
| bm_trees | 5 | part run | defect 465 466, fixed | ok by test | ok by test | count at 100; script at 40 | ran: s729; unrun: s1747 |
| bm_wind | 3 | part run | defect 465, fixed | ok by test | ok by test | count at 100 | ran: s729; unrun: s1747 |
| bm_sun | 5 | part run | defect 465, fixed | ok by test | ok by test | count at 100 | ran: s729; unrun: s1747 |
| co_12a | 6 | part run | defect 466, fixed | ok by test | ok by test | script at 10 | ran: s1142 s1341 |
| co_13a | 7 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s1141 s1142; unrun: s1418 s1460 |
| co_3a | 2 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| co_3b | 2 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| co_6a | 6 | needs a run | ok by test | ok by test | ok by test | all stages credited | unrun: s1417 |
| co_8a | 5 | needs a run | ok by reading | ok by test | ok by test | a friend credited 30 has no pick; 40 needs one, and the body at 20 holds each member's own | - |
| co_9a | 10 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| co_10 | 12 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| co_11 | 7 | part run | defect 466, fixed | ok by test | ok by test | script at 60 70 | ran: s1341 |
| co_12 | 5 | part run | defect 466, fixed | ok by test | ok by test | script at 10 | ran: s1341; unrun: s1417 |
| co_13 | 8 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s1141 s1142; unrun: s1418 s1460 |
| co_1 | 7 | part run | defect 466, fixed | ok by test | ok by test | script at 50 310 | ran: s1341 s861 s987; unrun: s1690 |
| co_2 | 10 | part run | defect 471, fixed | ok by test | ok by test | gap at 80 100 | ran: s1220; unrun: s1417 |
| co_3 | 8 | part run | defect 471, fixed | ok by test | ok by test | gap at 50 | ran: s1141 s1220 |
| co_4 | 10 | part run | defect 468 471, fixed | ok by test | ok by test | gap at 50 80; own: 100 answer, 110 answer; day timer: 80 90 | ran: s1220 |
| co_5 | 12 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s1220; unrun: s1417 s1460 |
| co_6 | 11 | part run | ok by test | ok by test | ok by test | all stages credited | ran: s1141; unrun: s1417 |
| co_7 | 11 | needs a run | defect 471, fixed | ok by test | ok by test | gap at 90 | - |
| co_8 | 8 | needs a run | ok by test | ok by test | ok by test | all stages credited | - |
| co_9 | 8 | part run | defect 466 471, fixed | ok by test | ok by test | script at 10; gap at 50; two members who both took 10 each roll their own spot; one shared body, the last roll wins, so one may be sent to the wrong spot | ran: s1142 |
