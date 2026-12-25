# Imperial Legion, Imperial Cult and Tribunal Temple quest audit (2026-12-22)

Every quest of the Imperial Legion (`il_`, 22), the Imperial Cult (`ic`, 96) and the Tribunal Temple (`tt_`, 31): 149 plans of
the quest matrix. Ids and stage numbers only. The town, wilderness and Daedric side quests are in
[side-quests.md](side-quests.md), the vampire clans in [guilds.md](guilds.md).

**An audit is not a played run.** 25 of the 149 were played by a two-player scenario that passed when it last ran
(2026-12-04, `bada13b8`; s1573 on `16cdd7c5`, FLAKY and then PASS). No fix named below has been played.

## Result

| | Plans |
|---|---|
| Played by a two-player scenario that passed, no defect found since | 17 |
| A defect found, fixed, the fix not played (8 of these were played before it) | 43 |
| Rule test and reading only, never played | 85 |
| Cut in the retail game: nothing starts or writes them | 4 |

No known defect is open in these three lines. 25 plans carry finding 471 or 503 (a friend refused although they missed nothing),
14 carry 505 (a friend credited the writer's failure), 4 carry 504 (a reward lost), 4 carry 480 (cures cast on an NPC or a creature), and one
each 469, 500, 501 and 502; a plan can carry several.
38 plans are in a scenario that is written and has never been run (s1410 to s1416, s1420, s1761 to s1764).

## How deep this went

- **Rule test, all 149:** `server/test/questaudit-legion-cult-temple.test.ts` (with `OMW_MWDATA=<Data Files>`) checks on the
  retail data that every speaker and every kill target forks or stands up again, that every item has a source for each
  character, and that every script that writes a stage runs on the character's own client. It also pins the stages that party
  credit must leave alone.
- **Reading, all 149:** every stage and the line or script that writes it was read once, by one reader. The scripts that keep a
  state of their own (escorts, day counters, the vow, the duel, the shrines' questions) were read for a relog.
- **Not done:** no quest was played for this audit. Walking, fighting and finding things in the world were not checked.
- **Class table:** the verdicts assume `[sharing] scriptClasses = true`.

## What the verdicts mean

- **played: sNNN** that scenario played it, or its row in `JOURNEY.md` says which part.
- **test** the rule test above holds, and the mechanism it relies on has its own tests. **test (414)**: an escort left waiting
  starts again after a relog or restart. **test (OT3-777)**: a day counter kept per character.
- **walked** a friend in a party went through it with a whole career on the real server, as a model of the client, not in a browser
  ([guilds.md](guilds.md#whole-careers-as-a-party-2026-12-23)).
- **read** nothing found by reading. No test, not played.
- **fixed N** finding N (`docs/sp-with-friends/`) broke it. A test failed before the fix. Not played.
- **Party** is a member beside the one who does the step. **Strangers** is all that others may have done to the quest's people
  and things before. A **private kill** (AI Fight under 80) is the attacker's party's own copy; a **hostile kill** is one shared
  fight that counts for everybody in it and stands again after 2 game hours.

## Imperial Legion (22)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| il_blueprints (100) | 1 item | read | walked | test | read |  |
| il_courtesy (100, 110) | 1 item | played: s1148 | walked | test | read |  |
| il_damsel (100, 200) | 1 private kill, escort | read | fixed 505, walked | test | test (414) | written, never run: s1410 (the offer) |
| il_falseordinator (100) | 1 private kill | read | walked | test | read | written, never run: s1412 |
| il_giantnetch (100) | 2 hostile kills | read | walked | test | read | both netches: a kill counts for its killers |
| il_gnisisblight (100, 200) | 1 private kill | fixed 480 | fixed 505, walked | test | read | cure or kill of the queen; she can be cured by a spell or scroll only, and until 480 the cure never reached the caster's own copy; 50 is written on the player's client. written, never run: s1762 (cured by a spell), s1411 |
| il_grandmaster (100) | 1 private kill | played: s496 | walked | test | read | the duel is private (arena rules); each member fights their own |
| il_knightshield (100) | 1 private kill, 1 hostile kill, 2 items | played: s1145 | fixed 471, walked | test | read | 40 and 80 are optional; the artifacts are lootable per character (draramu hloran, furius acilius) |
| il_maidentoken (100, 110, 120) | 1 private kill, 1 item | read | fixed 505, walked | test | read | written, never run: s1410 |
| il_necromancer (100) | 1 hostile kill | read | walked | test | read | sorkvild the raven: a kill counts for its killers |
| il_protectentius (100, 200) | 1 private kill, escort | read | fixed 505, walked | test | test (414) | saprius entius and the two ordinators are enabled per character. 200 (he died) expels, and stays with the one who reports it. written, never run: s1412 |
| il_rescuehermit (100, 200) | 5 private kills, escort | read | fixed 505, walked | test | test (414) | two ways: escort assaba-bentus, or kill the three ashlanders. Both are private copies. The escort's end (30) is written on the player's client |
| il_rescueknight (100, 200) | 1 private kill, 2 hostile kills | read | fixed 505, walked | test | read | 50 wants both kidnappers dead: own tally; 200 wants joncis dalomax dead; joncis dalomax is hidden per character at 100 |
| il_rescuepilgrim (100, 200) | 2 private kills, escort | read | fixed 471, 505, walked | test | test (414) | the escort is a copy per character; bought or fetched, 40 is passed by. written, never run: s1411 |
| il_rescueragash (100, 200) | 1 private kill, escort | read | fixed 505, walked | test | test (414) | written, never run: s1411 |
| il_scrapmetal (100) | 1 item | read | walked | test | read | written, never run: s1410 |
| il_smuggler (100, 200) | 2 private kills, 1 item | read | walked | test | read | written, never run: s1410 |
| il_talostreason (100) | 2 private kills, 1 item | read | walked | test | read | written, never run: s1412 |
| il_taxesbaladas | nothing | cut | cut | cut | cut | cut in the retail game: nothing writes it |
| il_traitorcoven | nothing | cut | cut | cut | cut | cut in the retail game: nothing writes it |
| il_traitorwarrior (100) | 1 hostile kill | read | walked | test | read | written, never run: s1412 |
| il_widowland (100, 120) | 1 private kill, 2 items | played: s482 | fixed 504, walked | test | read | 120: with or without the broadsword, by the topic asked: each member reports for themselves |

## Tribunal Temple (31)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| tt_alddaedroth (100) | 1 item | read | walked | test | read |  |
| tt_aldsotha (100) | talk only | read | walked | test | read |  |
| tt_assarnibibi (100, 110) | 1 item | played: s1161 | walked | test | read | 100 hands the ebony mail on, so a credited friend has it too |
| tt_balur (100) | talk only | read | fixed 502, walked | test | read | the shrine's spell is handed on with 100. The first stage's writer is the script on active_dae_molagbal2, not the abandoned shrinebalur |
| tt_compassion (100, 200) | 1 private kill, 1 item | played: s484 | fixed 505, walked | test | read | bulfim_gra_shugarz: cured on each character's own copy, by the potion given in dialogue, or by a spell since 480. Before 505, 200 (she died) reached only a friend already at 100 |
| tt_curingtouch (100, 200) | 1 private kill | fixed 480 | fixed 505, walked | test | read | lette is cured on each character's own copy; the potion given in dialogue always worked, a cure cast on her only since 480; a stranger's cure takes nothing away. 200 (she died) stays with the one who reports it. Written, never run: s1762 (cured by a spell), s1761 (she dies for one of two friends) |
| tt_dagonfel (100) | 1 item | read | walked | test | read |  |
| tt_diseasecarrier (100, 110) | 1 private kill, 1 item | read | fixed 505, walked | test | fixed 469 | tanusea veloth is sent away by a script of the character's own (TeleportTanusea); finding 469 covers a relog in between. Written, never run: s1763 |
| tt_falseincarnate (100) | 1 private kill, 1 item | played: s1165 | fixed 471, 504, walked | test | read | three lines write 100 and one adds potions: each member reports for themselves |
| tt_felmscleaver (100, 110) | 1 item | read | walked | test | read |  |
| tt_fieldskummu (100) | 1 item | played: s1160 | walked | test | read |  |
| tt_galomdeus (100) | 1 private kill | read | walked | test | read | raxle berne: 100 without the order gives three items more; the friend on the quest cannot hear that line, so nothing is lost |
| tt_ghostgate (100) | 5 items | played: s1160 | walked | test | read |  |
| tt_hairshirt (100, 110) | 1 item | read | walked | test | read |  |
| tt_hassour (100) | 1 hostile kill | read | fixed 471, 503, walked | test | read | stage 50 has only an abandoned writer |
| tt_llothiscrosier (100, 110) | 1 item | read | walked | test | read |  |
| tt_maargan (100, 110) | 1 hostile kill | read | walked | test | read | dremora_ttmg speaks, then fights: a private copy |
| tt_maskvivec (100) | 1 item | played: s1160 s1573 | walked | test | played: s1573 |  |
| tt_mawia (100) | 1 hostile kill | read | fixed 471, 503, walked | test | read | stage 50 has only an abandoned writer. Written, never run: s1764 |
| tt_ministryheathen (100, 200) | 1 private kill | fixed 480 | fixed 505, walked | test | read | assantushansar: as TT_CuringTouch, potion or spell |
| tt_mountkand (100, 110) | talk only | read | walked | test | read | the three riddle atronachs: a wrong answer's SetFight and StartCombat fork the one asked (189). Stages 11 to 13 have only abandoned writers |
| tt_palacevivec (100) | talk only | played: s1160 | walked | test | read |  |
| tt_pilgrimspath | talk only | read | walked | test | read |  |
| tt_puzzlecanal (100) | 1 item | played: s1160 | walked | test | read | the bridges and the drowning are per character (client class script); 50 before 100. written, never run: s1420 (the drowning room) |
| tt_rilmsshoes (100, 110) | 1 item | read | walked | test | read |  |
| tt_ruddyman (100) | 1 hostile kill, 1 item | played: s1160 | walked | fixed 500 | read | one kill of dreugh_koal kept him down for everybody for 72 game hours, and the shrine wants the own kill for its cuirass. Written, never run: s1764 (the cuirass after another player's kill) |
| tt_sanctusshrine (100, 110) | talk only | read | fixed 501, walked | test | read | stage 20 is a vow of silence: credited, a friend broke it with their next word (70). It is now each member's own to take. A broken vow (70) is not credited. Written, never run: s1761 (the vow) |
| tt_sevengraces (100) | talk only | played: s1160 | walked | test | played: s1160 | the steward's completedGraces is a local on each character's own client; it needs one cell change after the seventh shrine, as in vanilla |
| tt_staralor (100) | 1 hostile kill | read | fixed 471, 503, walked | test | read | stage 60 has only an abandoned writer |
| tt_stopmoon (100) | 5 items | played: s1160 | walked | test | read |  |
| tt_supplymonk (100, 200) | 1 private kill, 2 items | read | fixed 505, walked | test | read |  |

## Imperial Cult (96)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| ic0_akatosh_token | talk only | read | walked | test | read |  |
| ic0_imperialcult | talk only | played: s483 | walked | test | read |  |
| ic0_maran_token | talk only | played: s1144 | walked | test | read |  |
| ic0_septim_token | talk only | read | walked | test | read |  |
| ic0_stendarr_token | talk only | read | walked | test | read |  |
| ic10_aengoth | talk only | read | walked | test | read |  |
| ic10_baradras | talk only | read | walked | test | read |  |
| ic10_buckmoth_alms (50, 60) | talk only | read | fixed 471, walked | test | read | written, never run: s1414 |
| ic10_buckmoth_not (1) | talk only | read | read | test | read |  |
| ic10_cienne | talk only | read | walked | test | read |  |
| ic10_codus | talk only | read | walked | test | read | written, never run: s1414 |
| ic10_dular | talk only | read | walked | test | read |  |
| ic10_edwinna | talk only | read | walked | test | read |  |
| ic10_erranil | talk only | read | walked | test | read |  |
| ic10_estoril | talk only | read | walked | test | read |  |
| ic10_galthragoth | talk only | read | walked | test | read |  |
| ic10_hoki | talk only | read | walked | test | read |  |
| ic10_lirielle | talk only | read | walked | test | read |  |
| ic10_malpenix | talk only | read | walked | test | read |  |
| ic10_manis | nothing | cut | cut | cut | cut | nothing writes it |
| ic10_merthierry | talk only | read | walked | test | read |  |
| ic10_persius | talk only | read | walked | test | read |  |
| ic10_tauryon | talk only | read | walked | test | read |  |
| ic10_tongue | talk only | read | walked | test | read |  |
| ic10_yak | talk only | read | walked | test | read |  |
| ic11_shirt (50) | 1 item | read | fixed 471, walked | test | read | written, never run: s1414 |
| ic11_shirt_not (1) | 1 item | read | read | test | read |  |
| ic12_bacola | talk only | read | walked | test | read |  |
| ic12_banor | talk only | read | walked | test | read |  |
| ic12_benunius | talk only | read | walked | test | read | written, never run: s1414 |
| ic12_dinner (50) | 1 item | read | fixed 471, walked | test | read | written, never run: s1414 |
| ic12_dinner_not (0) | 1 item | read | read | test | read |  |
| ic12_dulnea | talk only | read | walked | test | read |  |
| ic13_fight | 1 item | read | read | test | read | cunius pelelius's fight is with the one who chose it |
| ic13_rich (45, 50) | 1 item | read | fixed 471, walked | test | read | written, never run: s1415 |
| ic13_rich_not (1) | talk only | read | read | test | read |  |
| ic13_rumor | talk only | read | walked | test | read |  |
| ic13_slave | escort | read | walked | test | read | written, never run: s1415 |
| ic14_delay | talk only | read | read | test | read |  |
| ic14_demand | talk only | read | read | test | read |  |
| ic14_flacassia | talk only | read | walked | test | read |  |
| ic14_mossanon | nothing | cut | cut | cut | cut | nothing writes it (the clerk's other journals do the work) |
| ic14_nottell | talk only | read | read | test | read |  |
| ic14_okan | talk only | read | walked | test | read |  |
| ic14_ponius (48, 50) | talk only | read | fixed 471, walked | test | read | written, never run: s1415 |
| ic14_ponius_not (1) | talk only | read | read | test | read |  |
| ic14_promise | talk only | read | read | test | read |  |
| ic14_shazgob | talk only | read | walked | test | read |  |
| ic14_sinyaramen | talk only | read | walked | test | read |  |
| ic14_tell | talk only | read | read | test | read |  |
| ic15_missing_limeware (50) | 1 item | read | fixed 471, walked | test | read | written, never run: s1413 |
| ic15_missing_not (1) | 1 item | read | read | test | read |  |
| ic16_haunting (50) | 1 hostile kill | read | fixed 471, walked | test | read | ancestor_guardian_heler: a private copy (quest kill). written, never run: s1413 |
| ic16_haunting_not (1) | 1 hostile kill | read | read | test | read |  |
| ic17_witch (50) | 1 hostile kill | read | fixed 471, walked | test | read | thelsa dral: see ic17_witch_not; 5 to 15 are written by nothing |
| ic17_witch_not (1) | 1 hostile kill | read | read | test | read |  |
| ic18_silver_not (1) | 1 item | played: s977 | read | test | read |  |
| ic18_silver_staff (50, 55) | 3 items | read | fixed 471, walked | test | test (OT3-777) | the staff and the two amulets are taken from each character's own copy of the bodies and chests |
| ic19_restless_not (1) | talk only | read | read | test | read |  |
| ic19_restless_spirit (50) | 4 hostile kills, 1 item | read | fixed 471, walked | test | test (OT3-777) | four smugglers: own tally; the amulet is on a body everybody loots from their own copy. played in part: s977: the offer after its days have passed. written, never run: s1413 |
| ic1_marshmerrow (5, 50) | 2 items | played: s483 | fixed 471, walked | test | read |  |
| ic1_marshmerrow_not (1) | talk only | read | read | test | read |  |
| ic24_oraclequest | talk only | read | walked | test | read | written, never run: s1416 |
| ic25_jonhawker (50) | 1 item | read | walked | test | read | written, never run: s1416 |
| ic25_jonhawker_free | 1 item | read | walked | test | read | the freed captive is hidden for the character who freed them only. written, never run: s1416 |
| ic26_amanin (50, 60) | 1 item | read | walked | test | read | written, never run: s1416 |
| ic26_amanin_free | 1 item | read | walked | test | read | the freed captive is hidden for the character who freed them only. written, never run: s1416 |
| ic27_oracle (50, 55) | 1 item | read | walked | test | read | written, never run: s1416 |
| ic27_oracle_a | 2 items | read | walked | test | read | adusamsi assurnarairan is hidden per character. written, never run: s1416 |
| ic28_urjorad (50, 55) | 2 hostile kills, 1 item | read | fixed 505, walked | test | read | 55 wants both assassins dead: own tally; 50 is the scroll. written, never run: s1416 |
| ic29_crusher (50) | 1 item | played: s1140 | fixed 504, walked | test | read | the line's end: one of two hammers by Blunt Weapon skill, so each member hands in their own. Written, never run: s1761 (a party's two hand-ins) |
| ic2_muck (5, 50) | 2 items | read | fixed 471, 504, walked | test | read | 15: a spell of the player's choice, so each member asks for their own |
| ic2_muck_not (1) | talk only | read | read | test | read |  |
| ic30_imperial_veteran (1, 10) | talk only | read | walked | test | read |  |
| ic3_willow (5, 50) | 1 item | read | fixed 471, walked | test | read |  |
| ic3_willow_not (1) | talk only | read | read | test | read |  |
| ic4_scrib (5, 50) | 1 item | read | fixed 471, walked | test | read |  |
| ic4_scrib_a | talk only | read | walked | test | read |  |
| ic4_scrib_not (1) | talk only | read | read | test | read |  |
| ic5_corkbulb (5, 50) | 1 item | read | fixed 471, walked | test | read |  |
| ic5_corkbulb_not (1) | talk only | read | read | test | read |  |
| ic6_rat (5, 50) | 1 item | read | fixed 471, walked | test | read |  |
| ic6_rat_not (1) | talk only | read | read | test | read |  |
| ic7_netch (5, 50) | 1 item | read | fixed 471, walked | test | read |  |
| ic7_netch_not (1) | talk only | read | read | test | read |  |
| ic8_bedraflod | talk only | played: s1143 | walked | test | read |  |
| ic8_briring | talk only | played: s1143 | walked | test | read |  |
| ic8_eiruki | talk only | played: s1143 | walked | test | read |  |
| ic8_heidmir | talk only | read | walked | test | read |  |
| ic8_ingokning | talk only | played: s1143 | walked | test | read |  |
| ic9_argonian_alms (30, 50, 60) | talk only | read | fixed 471, walked | test | read | written, never run: s1414 |
| ic9_argonian_not (1) | talk only | read | read | test | read |  |
| ic9_slave_hiding | escort | read | walked | test | read |  |
| ic_8_nord_alms (5, 50, 60) | talk only | played: s1143 | fixed 471, walked | test | read |  |
| ic_8_nord_alms_not (1) | talk only | read | read | test | read |  |
| ic_guide | talk only | read | walked | test | read |  |
