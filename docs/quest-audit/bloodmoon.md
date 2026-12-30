# Quest audit: Bloodmoon (OT3-2138, OT3-1063)

All 66 Bloodmoon journal quests, 2026-12-22. Stage numbers and record ids only. This continues
`main-tribunal-bloodmoon.md`, whose Bloodmoon rows are the state at hand-over.

**This is an audit, not a played run.** No quest was played for it, and none of the fixes below has run in a browser.
The `run` column names scenarios that passed earlier, on older builds, and may cover only part of the quest.

## What the words mean

| word | meaning |
|---|---|
| fixed *n* | finding *n* was shown by a failing test first, then fixed (`docs/sp-with-friends/`); unbaked |
| read | the scripts that drive the quest were read against the server and client rules; nothing found |
| rules | only the automatic checks below cover it; nobody read this quest line by line |
| lines | the quest's conversations were replayed on the retail dialogue for two characters (`s1741plan.test.ts`); not the engine |

**The automatic checks** run over the retail masters, so they cover every quest here: the hand-over's rules
(`questaudit-mq.test.ts`: party credit hands on scripts, counts and topics; no shared speaker is lost), every creature a quest
counts by a global (632), every actor whose own script resurrects it (630), every script that rolls a place (635), and every
actor a quest's script sets on another (638). Finding 704 (OT3-2099: a follower's hunters when the leader leaves) was fixed by
another lane.

**Played by a party of two, without the engine** (OT3-2547): `server/test/bloodmoondrops.test.ts` plays every quest here that has
a plan, Raven Rock included, against the real server with the retail phase tables: together, with the friend's page closed over
each step, and with a friend who comes along from the middle on. Afterwards the friend must reach the end alone. The model speaks
every line and writes the stages the game's scripts write; it runs no script, no walk and no fight, so a stage a script never
reaches would not show. It found 1273, and a few plans play one of two roads only (`NOT_ONE_ROAD` in `partydrops.ts`).

## The quests

| quest | stages | solo | party | strangers | run | open |
|---|---|---|---|---|---|---|
| bm_rumors | 10-100 | lines (100) | rules | rules | s1267; unrun s1882 | the rumor heard on Vvardenfell |
| bm_smugglers | 10-100 | rules | fixed 466, 471 | rules | s720 (from 93); unrun s1743 | - |
| bm_morale | 10-200 | lines (10-110, both endings) | fixed 471 | rules | unrun s1743 (10, 20), s1881 | 200, Nuncius's death |
| bm_cariusgone | 10-110 | rules | fixed 471 | rules | s720, s721, s722 | - |
| bm_stones | 10-100 | rules | fixed 465 | rules | s721, s722, s729; unrun s1747 | - |
| bm_water | 10-100 | read | fixed 465; read | rules | s721, s729 | a friend credited 50 never gets 60 alone; nothing asks for 60 |
| bm_earth, bm_wind, bm_sun, bm_beasts | 10-100 (105) | rules | fixed 465 | rules | s729 | - |
| bm_trees | 10-100 | fixed 630 (the grove's spriggans) | fixed 465, 466 | fixed 632 | s729 | - |
| bm_trial | 10-200 | rules | rules | rules | s722 | - |
| bm_skaalattack | 10-105 | read | fixed 471, 631 | fixed 638 (the guards) | s723, s724, s1221; s1575 failed 12-05 | - |
| bm_lycanthropycure | 10, 20 | rules | rules | rules | s724 (flaky) | the change and the cure belong to another lane |
| bm_draugr | 10-100 | rules | fixed 471 | fixed 632 (Aesliip's atronachs) | s723; unrun s1745; s1575 failed 12-05 | - |
| bm_ceremony1 | 10-100 | read | rules | rules | s724, s1221; unrun s1462 | - |
| bm_ceremony2 | 10-105 | fixed 636 (relog) | fixed 637, 704 | read | s724, s1221; unrun s1462 | - |
| bm_bearhunt1 | 10-105 | fixed 634, 636 (relog) | fixed 471, 637, 704 | read | s1221; unrun s1462 | - |
| bm_bearhunt2 | 10-100 | fixed 636 (relog) | fixed 637, 704 | read | unrun s1462 | - |
| bm_frostgiant1 | 10-100 | read | fixed 471 | fixed 632 (the ice trolls) | unrun s1744 | - |
| bm_frostgiant2 | 10-100 | read | fixed 471 | fixed 632 | unrun s1885 | - |
| bm_wildhunt | 10-100 | read, relog during Hircine's speeches included | fixed 466, 471; read (066) | rules | s725, s726, s1578 | the maze's gates after a relog |
| bm_wolfgiver, bm_wolfgiver_a | 10-120; 10 | fixed 630 (the innocent) | fixed 467 | rules | unrun s1463, s1465 | - |
| bm_meadhall | 10-120 | fixed 469 (relog) | rules | rules | unrun s1746 | 110, 120 (Svenja's death); Thirsk's doubles |
| bm_meadhall_a, _b, _c | 10; 10, 20; 10, 20 | rules | rules | rules | unrun s1746 (a, b) | seven days of _b |
| bm_ingmar | 10-100 | fixed 469, 633; lines (10, 20, 30) | rules | rules | unrun s1882 (to 30), s1884 (30-100) | the duel itself, until s1884 has run (a reload during it: fixed 639) |
| bm_bloodskal01 | 10 | read; lines | rules | rules | unrun s1882 | - |
| bm_furarmor | 5-10 | rules | rules | rules | none | - |
| bm_missionary | 10-130 | rules | fixed 466 | rules | none | - |
| bm_moonsugar, bm_retribution, bm_womanscorned | 10-100 | rules | rules | rules | none | - |
| bm_sadseer | 10-120 | rules | fixed 471 | rules | none | - |
| bm_cursedcaptain, _a | 10-100; 10 | rules | rules | rules | none | - |
| bm_airship | 5-100 | rules | fixed 471 | rules | none | - |
| bm_airship_a, _c | 10, 20 | rules (172: the wolf door) | rules | rules | none | - |
| bm_brodirgrove, bm_falmer, bm_tymvaul | 10-110 | rules | rules | rules | unrun s1745 | - |
| co_1 | 10-310 | rules | fixed 466 (the colony's timer) | rules | s987, s462, s861, s1341 | - |
| co_2 | 10-100 | read | fixed 471 | rules | s1220 | - |
| co_3, _3a, _3b | 10-70; 10, 20 | rules | fixed 471 | rules | s1141, s1220 (co_3) | - |
| co_4 | 20-110 | rules | fixed 468, 471 | rules | s1220 | - |
| co_5 | 10-210 | rules | rules | rules | s1220 | Baro Egnatius not read |
| co_6, co_6a | 10-200; 10-60 | rules | rules | rules | s1141 (co_6) | - |
| co_7 | 10-110 | read | fixed 471 | rules | none | - |
| co_8, co_8a | 10-150; 10-50 | read (co_8) | rules | rules | none | - |
| co_9 | 10-110 | rules | fixed 466, 471, 635 | rules | s1142 | - |
| co_9a | 10-100 | read | rules | rules | none | - |
| co_10 | 10-110 | fixed 630 (the spriggans) | rules | fixed 632 | none | - |
| co_11, co_12 | 10-70; 10-200 | rules | fixed 466 | rules | s1341 | - |
| co_12a | 10-150 | fixed 634 (the assassin's walk) | fixed 466 | rules | s1142, s1341 | - |
| co_13, co_13a | 1-70; 10-60 | rules | fixed 631 (the draugr) | rules | s1141, s1142 | - |
| co_choice, co_estate | 22-50; 0-50 | rules | fixed 467 (the estate) | rules | s1142, s1220, s1341; unrun s1460 | the last stages: read only |

## Raven Rock on both sides, played by two (2026-12-22)

`server/test/careerdrops.test.ts` plays Carnius's road to the end (CO_Choice 50, CO_4 100, CO_7 110, CO_10 110, CO_11 70, and his own quests
_6a, _8a, _9a, _12a, _13a), every quest of both sides an hour after a stranger did it, or did the other side's, and two friends in one
party, one for Falco and one for Carnius, quest against quest. `bloodmoondrops.test.ts` has the friend who drops or comes late. Found: **1288**
(your friend's kill of Graring or Falco failed your quest) and **1289** (Falco stood up again for the second of two assassins). A
model of the client: no fight, no walk, no picture.

Every step of both sides, and what stands or falls for whom: [side-steps-raven-rock.md](side-steps-raven-rock.md) (25 December 2026, by reading).

## Open questions

- **Two sides in one party** (CO_Choice 40 and 50): a follower sees the leader's colony (the rule of finding 066). Falco and Carnius
  stay alive for whom they still have work (1180); the rest is decision B of [opposite-sides.md](opposite-sides.md).
- **A werewolf and a human in one party:** from the spirit bear to Hircine no defect
  found (`bloodmoon-wolfandhuman.test.ts`, either one leading; table of [opposite-sides.md](opposite-sides.md)); at Castle Karstaag the human keeps Krish (1180; unrun s1885).
- **A server restart in the middle of a hunt:** the store keeps the hunters (636); that half was read, not tested.
- **Actors a script kills** (`SetHealth 0`: the Greathall's guard, Thirsk's dead, the two trackers, Falco Galenus): checked over the
  retail tables, every one dies a story death, so a stranger still finds them alive.
- Negative counts already stored by the bug of 637 are not repaired.
- Not reached: the colony timer's moves of the first settlers, the estate's building stages, Thirsk's doubles and builders, the
  day counters of the Factor quests.
