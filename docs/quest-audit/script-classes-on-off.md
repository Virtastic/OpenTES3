# Script classes on or off: what each fix needs

Checked 2026-12-22 on `ot3-fan-hf15scen` (665a4f984), for the decision on `[sharing] scriptClasses` at the Christmas release.
Corrected the same day for findings 886, 1280, 1390 and 1391: the rows marked **cured** were failures when this was first counted.
**Read in the code, nothing was played for it.** Live runs with the switch OFF today.

## The answer

- **Turn it ON, if the release gate passes with it on.** With OFF, 6 of the findings fixed since live do not reach the
  player, or only in part: 472, 526, 630, 637, 890 and 1180. It was 12: findings 1280 and 1391 cured five (131, 787, 887,
  1270, 1280), and 886 is repaired for both settings. With ON one is left, and it can hardly be noticed (297).
- **What is missing for ON is proof, not code.** The scenarios that turn the switch on themselves have passed on earlier
  builds, but no log shows the release gate, or the proof list of finding 061, run with it on. The first such run is the rehearsal
  planned on fa9f1157.
- **Before the switch:** 886. Repaired later the same day, for both settings (see its row); no browser has shown it yet.

## How it was counted

652 findings had a commit since live (8093645c). 165 of them touch script classes, own scripts, peer tables, script orders or
OnDeath, in the fix, the test or the text. Each of the 165 was judged for both settings.

| | findings |
|---|---|
| hold in both settings | 132 (for 66 of them the switch cannot matter) |
| the defect exists only with ON, and the fix holds there | 18 |
| the defect exists only with OFF, and the fix holds there | 2 |
| **fail in at least one setting, or work only in part** | **13**, of which 6 are cured since |

Limits: the 13 were traced through the code by two readers. Most of the "holds" were read, not traced. The other 487 findings were left out by a search for
words, so one that depends on the switch without naming anything of it could be missing.

## The thirteen

| finding | OFF | ON | its test covers | what the player loses | repair for that setting |
|---|---|---|---|---|---|
| [131-global-script-cross-cell-writes](../sp-with-friends/131-global-script-cross-cell-writes.md) | **cured** (was part) | holds | OFF only | A relog or reload during Hircine's opening speech brings back waking 8 but speech 0: he never speaks again, BM_WildHunt stays at 20 and the player is held in the glacier. | done in finding 1391: the server names the script |
| [297-dagoth-shield-reads-shared-heart](../sp-with-friends/297-dagoth-shield-reads-shared-heart.md) | holds | part | OFF only | Dagoth Ur can keep his last shield (Shield 50) if the Heart is struck four times within a minute. Next to nothing: his script refills him to 1,000 health anyway, and the next blow on the Heart ends the fight. | rate spell orders per spell, as finding 065 did for stats (`scriptorders.ts` `rateKind`) |
| [472-robot-bet-death-shared-with-the-party](../sp-with-friends/472-robot-bet-death-shared-with-the-party.md) | FAILS | holds | ON only | A friend standing by the wager gets the robot's death on their own count and can never settle their own bet, so MS_BattleBots2 does not open for them. | none cheap: the bettor is known only from the ordered fight |
| [526-ghostgate-stays-down-for-friends-and-companions](../sp-with-friends/526-ghostgate-stays-down-for-friends-and-companions.md) | FAILS | holds | ON only | A friend sees the gate still shut after someone presses the switch and has to press it too. | none cheap: the press is handed to the peer only for a world-class script |
| [630-script-resurrect-never-rises](../sp-with-friends/630-script-resurrect-never-rises.md) | FAILS | holds | ON only | The innocent of the werewolf cure does not rise for his second death, so BM_WolfGiver stays at 110. The spriggans of CO_10 do not rise either, so CO_10 stops at 10 or 20 (Unel Lloran sends everybody away below 30). BM_Trees can be finished: its seeds lie on the riekling. A forest spriggan never lets her body be opened. | none cheap: Resurrect is an order |
| [637-friends-hunt-counts-go-negative](../sp-with-friends/637-friends-hunt-counts-go-negative.md) | part | holds | ON only | Two friends on BM_Ceremony2 or BM_BearHunt2 each lose the other's hunters from their count, it can go below zero, and the stage that waits for zero (50 / 30) may never come. | none cheap: OnDeath needs the grant |
| [787-no-companion-share-for-the-credited-friend](../sp-with-friends/787-no-companion-share-for-the-credited-friend.md) | **cured** (was FAILS) | holds | OFF (1391) | The friend credited with BM_Beasts 30 still cannot take the arrow out of the bear. | done in finding 1391 |
| [886-puzzle-canal-closed-after-login](../sp-with-friends/886-puzzle-canal-closed-after-login.md) | **cured** (was part) | **cured** (was FAILS) | both | Who solves the Puzzle Canal, logs out and later walks back in finds both bridges gone: for good with ON; with OFF until they let themselves drown once more. Who logs in inside the room is probably safe (scripts wait for the restore there). Without the bridges the shrine cannot be reached on foot (see the notes below). | **repaired** after this was counted (OT3-2335): the server keeps the bridges for whoever has the glow and the force field gone, whatever the script does on a new page |
| [887-hidden-once-stands-again-after-relog](../sp-with-friends/887-hidden-once-stands-again-after-relog.md) | **cured** (was part) | holds | both (OFF: 1391) | After a relog every statue in Hircine's maze stands again and can let out another werewolf. | done in finding 1391 |
| [890-hunter-killed-while-its-friend-is-away](../sp-with-friends/890-hunter-killed-while-its-friend-is-away.md) | part | holds | ON only | A killer on the same hunt loses one from their own huntercount, which then cannot end at zero. | as 637 |
| [1180-friend-lost-the-giver-my-quest-killed](../sp-with-friends/1180-friend-lost-the-giver-my-quest-killed.md) | part | holds | OFF only | The friend who only stood by gets Corprus and stage A2_2_6thHouse 50 from a death that is not theirs. | as 637, or `killEffectCheck = "enforce"` (see the end) |
| [1270-friend-away-while-the-box-is-read](../sp-with-friends/1270-friend-away-while-the-box-is-read.md) | **cured** (was part) | holds | OFF only | As 787: the friend credited with BM_Beasts 30 cannot take the arrow out of the bear. | as 787 |
| [1280-mages-guild-never-took-you-back](../sp-with-friends/1280-mages-guild-never-took-you-back.md) | **cured** (was FAILS) | holds | both | A member the Mages Guild has expelled, who looks in once per session, is never taken back. | done in fe8d9cf63 (ot3-fan-b4-guildplay): the server names every client script that notes the day |

Why they failed, with the place in the code (131, 787, 886, 887, 1270 and 1280 as they were before their cure):

- **131:** quests.lua:952-959 files nothing while the player stands in the target's own cell and leaves it to that cell's own watch (quests.lua:1036-1062), which with the switch off covers only the scripts named in OwnScripts. wildhuntStartScript sets bm_hircine.speech to 1 with the player already in Mortrag Glacier: Entry, and hircine1Script (client class) is not named. The other rows (cell checks, talk watch) hold.
- **297:** On, the page orders the shield changes and all AddSpell/RemoveSpell on one actor share 6 a minute (scriptorders.ts:257, 485-486; only stat orders are split by name). Four Keening hits need 7 (rem01 add02 rem02 add03 add04 rem03 rem04), so within 60 s the last is dropped as rate; the page has already removed its own copy and does not ask again. The wrong-Heart read the finding fixed does not exist when on. The scenario s1700 runs off. Read in code, not played.
- **472:** The rule that a wager robot's death is the bettor's alone reads the ordered fight, noted only when a page's StartCombat order is accepted (server.ts:1029). Off, the page does not order it (puppets.cpp:1745) and the server refuses it (worldstate.ts:7036), so the death has no fighter and killeffects.ts:207 gives it to every witness. s2064 runs on; the unit test calls noteOrderedFight itself.
- **526:** The press goes to the peer only when the class table says world (mwlua/worldbindings.cpp:275). Off the table is empty: the presser's own page lifts the gate, no pose is sent (puppets.cpp:1811-1820), and the peer's echoes go to the one who pressed only (quests.ts:2618-2640).
- **630:** OFF OpResurrect (statsextensions.cpp:1493) sends an order only if ordersPuppet (puppets.cpp:1735-1745), false with an empty table, so only the local puppet rises; the server also needs acceptScriptOrders (worldstate.ts:6913, set at server.ts:501), so the character's dead fact stays. scriptRisen is set only by an order (scriptorders.lua:206, actors.lua:910).
- **637:** OFF each friend still gets their own hunters (worldstate.ts:5714), but "the death comes off its owner's count only" is done in server.ts:2041-2047 through sendOnDeath, which returns at once OFF (quests.ts:782). Both friends' pages run hunter2Script's OnDeath, and allowGlobal (killeffects.ts:303) accepts both as owners.
- **787:** beastbearScript sets companion to 1 by itself when the five rieklings are dead, with no touch and no talk. OFF no watch files it (quests.lua:1037-1058, config.ts:756) and a later click takes the 1 as its baseline (quests.lua:945), so creditLocals (quests.ts:2084) waits for a report that never comes.
- **886:** The field, glow and stairs stay away in both, but not the bridges. On a new page puzzlecanal starts at state 0 and disables both bridges in the entry frame, before the server's cell state can arrive (sent only on the page's cell change, connection.ts:2410; engine.cpp:273-330 has no wait), and that Disable becomes the character's own fact (objects.lua:3454-3523, capture.ts:165-173). ON the filed state 100 is then replayed (objects.lua:3228-3237) and at 100 the script never enables them; OFF state is not filed (quests.lua:1037-1058), so it stands at 10 and drowning again opens them. s1420 with its relog has not run; the plan test checks tables only. **Repaired since:** capture.ts `opened`, content-table.ts `openedWay`, worldstate.ts `keepWays` (canalway886.test.ts, both settings).
- **887:** The fix hides by the character's filed local (content-table.ts:882), which is never filed OFF (quests.lua:1037-1058). The Heart has no defect OFF, since HeartDestroyed is restored and its script hides it again; the statues' doOnce is lost, so they stand again. Whether the server would refuse the second PlaceItem was not traced.
- **890:** The owner's half holds. OFF the killer's page runs hunter2Script's OnDeath too: sendOnDeath is skipped (quests.ts:782), nobody is muted under observe (server.ts:2051-2053) and OpOnDeath passes (statsextensions.cpp:1318-1338).
- **1180:** Private fights hold (muted, worldstate.ts:2990). In a shared fight OFF under observe the spared friend's page is not muted (worldstate.ts:5373, server.ts:2051-2053) and runs an unguarded OnDeath, as Dagoth Gares's; the server only counts the report. The shared-world test looks at facts and counts, not at OnDeath.
- **1270:** Sotha Sil and the junction box (click) and the smugglers (talk) are filed in both. The bear's companion (BM_Beasts 30) is never sent OFF (quests.lua:1037-1058, 945; config.ts:756).
- **1280:** expelledMG is client class and not in ownLocalScripts, so OFF its myDay is never filed (quests.lua:1037-1058, config.ts:756). Same for the day in ahnassiScript, NibaniMaesa and SvenjaThirsk.

887: whether the server lets the second werewolf be placed was not traced to the end.

886, the shrine without the bridges: worked out from the retail meshes and placements, not played. The floor ends on the
south side at y 4,320 and goes on at y 5,344, both about 320 above the water: a gap of some 1,020 units with nothing to climb
out on at the north side. On foot or swimming there is no way; with both bridges the far hall is reached. Levitation crosses,
and so may a strong Jump. The quest is `TT_PuzzleCanal`, one of the Pilgrimages of the Seven Graces, which the Temple asks
for before it gives higher duties. The main quest does not ask for it.

## What else players lose with OFF

These are older than the 165, and only ON repairs them.

- **What quest scripts tell an NPC does not reach the NPC** (finding 184). Walking, following, healing, spells, standing up
  again, the werewolf change, and NPC against NPC: the player's page runs the line, but the server refuses the order.
  In the retail files 134 scripts carry such a line behind a journal stage. That is an upper bound: some of the lines also run
  on the sim peer. Examples: the followers' own scripts, Karrod's duel, the trackers of BM_BearHunt1, the Skaal werewolves,
  Raven Rock's colonists.
  Finding 184 said 172. It counted `StartCombat Player`, which does arrive with OFF, by a claim of its own
  (`scriptcombat`, `aiextensions.cpp` OpStartCombat), and lines that only change Fight or Hello.
  **The quests this stops** (the staff card, [PLAYTEST-OPS.md](../PLAYTEST-OPS.md) "Quests that stop with `[sharing] scriptClasses` off", says
  the same in short). Read from the retail scripts and dialogue (OT3-2531); "played by" names the scenario that plays the walk with the switch ON.

  | quest | what never happens with OFF | how it can end with OFF | played by, with ON (all unrun) |
  |---|---|---|---|
  | Raven Rock, Falco's side (CO_6) | Uryn Maren walks to his ore (CO_6 50) | he catches you (100). Only the end of CO_6 or CO_6a sets ColonyState 9, and no later errand opens before that | s2065 |
  | Raven Rock, Carnius's side (CO_6a) | the same walk and back (CO_6a 50) | stays at 40, the colony as above | s2065 |
  | Raven Rock's grove (CO_10, both sides) | the four spriggans rise twice (30) | stays at 10 or 20; reached only after CO_6 or CO_6a | none |
  | Rite of the Wolf Giver (BM_WolfGiver) | the innocent rises as a werewolf (120, the cure) | stays at 110, still a werewolf | s1465 |
  | The Ristaag (BM_BearHunt1) | Rolf, Sattir and Grerid walk (40 to 80) | lost at daybreak (105); the main quest goes on | s2066 |
  | Shrine of the Dead (TR_ShrineDead) | Urvel Dulni cleanses the shrine (60) | only once Dulni is dead (110); the main quest goes on | s2060 |
  | The jealous wife (MS_Adulterer) | Taren Andoren walks to his meeting (30) | caught (110), or with a death (120, 130); never 150 | s2067 |

  s715 and s729 pass with OFF, but both set these stages by hook. Karrod's duel (TR_Champion) does not begin by itself with OFF; the player can strike
  first, as s714 does.
- **A script forgets at logout.** 468 of the 774 client scripts on placed objects keep a variable of their own. With OFF the
  server files it only after a click or a talk, or if the script is named in `ownLocalScripts` or by the server itself (1280, 1391). With ON it files all of them.
- **A friend who only stood by runs the death script too** (findings 066, 637, 890, 1180 share this).
- **What a script does to an NPC's disposition** (OT3-451) stays on the page (read, not traced).

## What players lose with ON

- 297, above; 886 as well, had it not been repaired since.
- **Defects only ON has.** Their fixes hold, so the release must contain all of them: 188, 189, 197, 495, 514, 517, 625, 634, 644, 672, 698, 700, 703, 724, 725, 731, 816, 817.
- **Unknown faults.** All live play so far was with OFF. That is the real risk of the switch, and the reason for the gate run.

## Tests

| findings that hold in both settings | |
|---|---|
| tested in both (6) | 130, 701, 705, 727, 903, 1262 |
| tested with OFF only (31) | 190, 192, 482, 496, 498, 500, 596, 620, 641, 643, 691, 694, 697, 704, 730, 742, 743, 746, 760, 763, 764, 765, 812, 889, 941, 1001, 1002, 1140, 1181, 1230, 1281 |
| tested with ON only (8) | 631, 632, 635, 636, 638, 709, 780, 985 |
| test does not say or does not reach the switch (21) | 186, 187, 298, 398, 466, 467, 468, 480, 529, 558, 702, 726, 729, 784, 786, 809, 980, 981, 982, 986, 1159 |
| the switch cannot matter (66) | 193, 295, 296, 299, 382, 396, 397, 429, 430, 431, 434, 436, 445, 448, 473, 484, 497, 511, 515, 520, 522, 530, 533, 535, 536, 550, 552, 566, 568, 582, 593, 594, 613, 616, 621, 622, 633, 645, 652, 680, 681, 686, 688, 690, 693, 695, 696, 713, 740, 767, 801, 808, 863, 864, 906, 942, 960, 967, 1023, 1084, 1122, 1125, 1126, 1260, 1261, 1304 |
| defect only with OFF (2) | 646, 815 |

A server test that does not set `sharing: { scriptClasses: true }` runs with OFF. If ON is what ships, the "OFF only" row
is what the gate run has to stand in for.

## If it stays OFF

131, 787, 1270, 1280 and the statues of 887 need no setting any more: the server names their scripts from the tables, whatever
`ownLocalScripts` says ([1391](../sp-with-friends/1391-forgotten-with-script-classes-off.md)). It needs a build with new tables.

472, 526, 630, 637, 890 and 1180 have no such cheap repair. `killEffectCheck = "enforce"` might stop 1180, but it also refuses
honest fighters outside the party, and it has not passed a playtest.
