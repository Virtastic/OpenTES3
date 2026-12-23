# The solo quest matrix of build fa9f1157, plan by plan

Run of 2026-12-22 23:42 to 2026-12-23 01:51 UTC: WebGPU on the Arc, one player per quest, up to 7 browsers at once in one shared world. Every
plan that did not pass was judged against the retail scripts and dialogue lines and against the server log kept with its row. Ids and stage numbers only.

## Result

| group | plans | what it means |
|---|---|---|
| passed | 673 | every step reached; 27 of them only when played again |
| stopped, the game was wrong | 11 | each has a finding, and every fix is merged; none has been played since |
| **not proven, runner** | 10 | the runner could not make the trip, so the rest of the quest was not played. **Not passed:** bm_meadhall, bm_missionary, co_1, co_10, co_4, co_6, co_7, co_9, co_choice, co_estate |
| stopped, the plan or the runner was wrong | 59 | the game did what the original does |
| stopped, as in the original | 1 | mv_runawayslave |
| stopped, no verdict on the quest | 1 | ms_blackdart |
| nothing to play | 17 | 15 journals nobody writes, and 2 that the plans missed (below) |
| **all plans** | **772** | |

"Passed" is not the same as played by hand. In most plans some stages, items, ranks or kills are set by test hooks: 664 of the 673 passes are of that kind, 9 were played with none.

**Beyond a stop nothing was played.** The 82 stopped plans need a new run once the plans and the runner are corrected. What they have until then is the replay
without a browser: `server/test/hostile.ts` plays a plan step by step on the retail dialogue. On branch ot3-fan-hf15scen of 2026-12-23 749 of the 755 plans with
steps play to their end there, and so do all stopped plans but three:

- **hh_retaliation:** the plan of this run spoke to a dead man. The corrected plan (35e32c764) asks Angahran; it has not been played. No other proof of stage 60.
- **ms_bouncer:** the replay stops at 130. `textlessstage.test.ts` plays the other ending: Galms Seles agrees, and Hession pays 1000 gold.
- **bm_skaalattack:** the replay stops at 40. Scenarios s723, s724 and s1221 played parts of this quest.

That replay used the plans as they were before 42f4ce705. It sees no fights, doors, walks or scripts that run by themselves.

## The game was wrong

| quest | stopped at | what it was |
|---|---|---|
| bm_smugglers | 90 | Finding 1444: Gualtierus Spurius attacked the player whose story had calmed him |
| bm_wildhunt | 65 | Finding 1433: Tharsten Heart-Fang stood calm after the fight, and the page opened no window |
| co_9a | 80 | Finding 1462 (Hroldar stood switched off, no blow reached him) and 1463 (he stopped at his first halt) |
| fg_corprusstalker | 90 | Finding 1465, most likely: for up to half a second after a fall the page counted a kill twice, and Berwen's line wants exactly one. The double count is proven by a test on the engine's own functions; that it hit this very question, 1.4 s after the kill, is not. A player who asks again gets the answer |
| hh_odirniran | 30 | Finding 1433: Remasa Othril stood calm, and the page opened no window |
| ms_umbra | 50 | Finding 1433: Umbra killed the player, and after the respawn the page still counted the fight |
| mt_db_carecalmo | 50 | Finding 1433. The calm from Eno Hlaalu's line did arrive (`world.far_calm`, ok) and the server granted the talk; the page still said "in combat" |
| mv_recoverwidowmaker | 50 | Finding 1460: Botrir was gone from the screen for good when the player came back before him |
| mv_slavemule | 101 | Finding 1431: Rabinna never followed, because another person's line hands her over |
| va_vamphunter | 10 | Finding 1433 (talk granted, no window). The attack before it is the runner's: see va_vampchild |
| va_vampmarara | 40 | Findings 1433 and 1434: the page began a fight of its own with Marara in the middle of the talk |
| tr_killgoblins | 57, passed when played again | Finding 1430: the player left before the goblin's death had ended, and the stage was lost |

Found while judging the other rows: finding 1490 (ms_thief, ms_warlords_a: somebody a script killed left no body; merged as 1a78321e0) and its
second half 1491 (somebody the same script had sent off first; OT3-2698).

## Not proven: the runner could not make the trip

To be played again on today's build. The runner is corrected (6b2ff3fcb: it tries the next thing in the cell, then a load door).

| quest | stopped before | why |
|---|---|---|
| bm_meadhall | 100 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: `ex_s_door_double_fixing`, the new door of Thirsk (`thirskrepair`, on at BM_MeadHall 40) |
| bm_missionary | 40 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: `ex_s_door_double_fixing`, the new door of Thirsk (`thirskrepair`, on at BM_MeadHall 40) |
| co_1 | 50 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |
| co_10 | 40 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock. Past it, stage 30 needs script classes on (finding 184; s2172) |
| co_4 | 50 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |
| co_6 | 60 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |
| co_7 | 20 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |
| co_9 | 20 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |
| co_choice | 25 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |
| co_estate | 20 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock (`colonyminedoor`, CO_2 10) |

## The plan or the runner was wrong

"Corrected by" names the commit on ot3-fan-hf15scen. For a plan it was checked by building the plans before and after it: the step in question has changed as the
reason asks. Whether the quest now plays through in a browser is not known yet.

Stopped in the last attempt:

| quest | stopped at | why | corrected by |
|---|---|---|---|
| bm_moonsugar | 10 | Runner: Severia Gratius appears at BM_Morale 100, and it looked before setting that stage | 6b2ff3fcb |
| bm_retribution | 60 | Plan: Sigvatr's script writes 60 only below stage 50. Found on the way: finding 1389, fixed and merged | 35e32c764 |
| bm_rumors | 10 | Plan: it chose a hostile smuggler. Any Imperial's "latest rumors" gives the stage | 42f4ce705 |
| bm_skaalattack | 50 | Plan: `wereskaalScript` puts Korst Wind-Eye outdoors at -159017,212262. He stood there; the plan looked in the hut. Behind it finding 1465: stage 30 was written after one of the two werewolves | 35e32c764, 42f4ce705 |
| bm_wolfgiver | 40 | Plan: the stage that brings this person out is missing from it | 42f4ce705 |
| bm_wolfgiver_a | 10 | Plan: the stage that brings this person out is missing from it | 42f4ce705 |
| co_11 | 40 | Plan: Gratian Caerellius appears at CO_5 70 | 42f4ce705 |
| co_12 | 100 | Runner: it set the stage by hand, so the script that brings the person out never ran | 35e32c764 |
| co_13 | 5 | Runner: the speaker appears after another quest's stage, and it looked before setting that stage | 6b2ff3fcb |
| co_13a | 20 | Plan: Toralf comes between 20:00 and 22:00 | 42f4ce705 |
| co_2 | 40 | Plan: hand-to-hand was below 20, and the line for that answered; it writes the same stage | 42f4ce705 |
| co_3a | 20 | Runner: its order to hand over the picks went to the mine door of Raven Rock (`ex_colony_minedoor`), which is switched off at this stage, so no script ran it. It did not look at the answer and waited its 20 s. A player's own script does not lose an AddItem this way (from the script and the runner's code) | 6b2ff3fcb |
| co_3b | 10 | Runner: Apronia Alfena appears at CO_3 30 (`colonyapronia`), and it looked before setting that stage | 6b2ff3fcb |
| co_5 | 50 | Plan: Apronia Alfena appears at CO_3 30 (`colonyapronia`); it had no such step | 42f4ce705 |
| co_6a | 40 | Runner: Uryn Maren appears at CO_3 10 (`colonyuryn`), and it looked before setting that stage | 6b2ff3fcb |
| co_8a | 20 | Plan: the script wants Graring, Hidar and Aenar dead and a nordic pick; the plan kills Graring | 35e32c764 |
| eb_pest | 10 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| hh_disguisedarmor | 50 | Runner: it sets a variable that the game's script sets back, since the real item is not in place | 42f4ce705 |
| hh_retaliation | 60 | Plan: it chose the murdered Ralen Hlaalo as the speaker (health 0 in the retail record) | 35e32c764 |
| hh_stronghold | 70 | Runner: it set the stage by hand, so the script that brings the person out never ran | 42f4ce705 |
| hospitality_papers | 1 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| hr_guardsarethi | 50 | Plan: Arsyn Salas appears with Athyn Sarethi's greeting at stage 10 (INFO 26083136888685713), which the plan skips | 35e32c764 |
| hr_stronghold | 70 | Runner: it set the stage by hand, so the script that brings the person out never ran | 42f4ce705 |
| ht_odirniran | 30 | Plan: without a Telvanni rank the script ShishiOdirniranFights leaves these people hostile | 42f4ce705 |
| ht_shishi | 50 | Plan: without a Telvanni rank the script ShishiOdirniranFights leaves these people hostile | 42f4ce705 |
| ht_stronghold | 50 | Plan: the greeting (INFO 1981721652168218966) counts the soul gems in the pack; the plan set the variable by hand | 35e32c764 |
| ht_theranaclothes | 70 | Runner: it sets a variable that the game's script sets back, since the real item is not in place | 42f4ce705 |
| ic25_jonhawker | 10 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| ic26_amanin | 10 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| mg_sabotage | 100 | Runner: it sets a variable that the game's script sets back, since the real item is not in place | 42f4ce705 |
| mg_soulgem2 | 100 | Runner: it sets a variable that the game's script sets back, since the real item is not in place | 35e32c764 |
| ms_badpets | 150 | Runner: it asked while five of the six rats were counted | 42f4ce705 |
| ms_barbarianbookc | 1 | Plan: dilbornScript wants five people dead; the plan kills fewer | 35e32c764, 42f4ce705 |
| ms_bouncer | 110 | Plan: it killed Denegor and expects the ending for sparing him. The game answered with 130, which is right | 35e32c764, 42f4ce705 |
| ms_natural | 40 | Plan: the stage that brings this person out is missing from it | 42f4ce705 |
| ms_performers | 120 | Plan: another line answered and leads on as well; it accepts only one | 42f4ce705 |
| ms_summoner | 1 | Plan: Ovis Velas appears after a talk with Drathas Reyas | 42f4ce705 |
| ms_thief | 40 | Plan: the script puts Alvan Llarys in Godsreach (704,1891), where he stands. The dead of this quest left no body: finding 1490, fixed and merged | 42f4ce705 |
| mt_writnavil | 100 | Plan: another line answered and leads on as well; it accepts only one | 35e32c764, 42f4ce705 |
| mt_writvendu | 110 | Plan: another line answered and leads on as well; it accepts only one | 35e32c764, 42f4ce705 |
| mv_bountyhunter | 50 | Plan: the dancer's greeting only says goodbye; anybody else in Suran gives the stage | 35e32c764, 42f4ce705 |
| romance_ahnassi | 37 | Plan: it takes the answer after which Ahnassi leaves for good | 42f4ce705 |
| tg_ss_generosity1 | 10 | Plan: the gloves were not worn ("You aren't wearing the gloves") | 42f4ce705 |
| tg_ss_greedyslaver | 30 | Plan: Brallion stands in Fara's Hole in the Wall from stage 10 (`brallionScript`) | 42f4ce705 |
| town_ald_ienas | 1 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| town_balmora | 1 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| town_sadrith | 1 | Plan: the chosen speaker never has this line (NoLore, or a greeting without topics) | 35e32c764 |
| tr08_hlaalu_alen_a | 1 | Plan: the writ's script writes only from TR08_Hlaalu 70 on | 35e32c764 |
| tr08_hlaalu_berano_a | 1 | Plan: the writ's script writes only from TR08_Hlaalu 70 on | 35e32c764 |
| tr08_hlaalu_hloggar_a | 1 | Plan: the writ's script writes only from TR08_Hlaalu 70 on | 35e32c764 |
| tr09_journalist | 95 | Plan: another line answered and leads on as well; it accepts only one | 35e32c764, 42f4ce705 |
| tr_assassins | 10 | Runner: the speaker appears after another quest's stage, and it looked before setting that stage | 6b2ff3fcb |
| tr_champion | 10 | Runner: the speaker appears after another quest's stage, and it looked before setting that stage | 42f4ce705 |
| tr_missinghand_02 | 90 | Plan: SalasDead writes this stage only from TR_MissingHand_02 1 on | 35e32c764, 42f4ce705 |
| va_vampamulet | 10 | Plan: Volrina Quarra speaks to Quarra vampires only ("Were you not of my blood, I would kill you"); the plan has no such step | 42f4ce705 |
| va_vampblood | 10 | Runner: it makes the character a vampire only after the arrival in the lair. A real member is known at the door: ownlair.test.ts passes; s2176 (OT3-2690) has not been run yet | 6b2ff3fcb |
| va_vampchild | 10 | Runner: it makes the character a vampire only after the arrival in the lair. A real member is known at the door: ownlair.test.ts passes; s2176 (OT3-2690) has not been run yet | 6b2ff3fcb |
| va_vampcountess | 10 | Runner: it makes the character a vampire only after the arrival in the lair. A real member is known at the door: ownlair.test.ts passes; s2176 (OT3-2690) has not been run yet | 6b2ff3fcb |
| va_vampcult | 10 | Plan: Volrina Quarra speaks to Quarra vampires only ("Were you not of my blood, I would kill you"); the plan has no such step | 42f4ce705 |

Stopped once and passed when played again:

| quest | stopped at | why | corrected by |
|---|---|---|---|
| b2_ahemmusasafe | 40 | Tool: the browser gave no answer for 300 s. Another review looks for the cause | none needed: passed alone |
| b5_morvaynhort | 20 | Runner: what the plans before it had left behind (judged from the row) | none needed: passed alone |
| b5_ramoranhort | 20 | Runner: what the plans before it had left behind (judged from the row) | none needed: passed alone |
| b6_ynglinghort | 10 | Plan: the character had 1000 gold, so the other form of the same line answered; it writes the same stage | none needed: passed alone |
| co_3 | 30 | Plan: with Gidar killed first, CO_1 most likely goes to 300 and not to 10 (read from the scripts) | 42f4ce705 |
| ht_archmagister | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the door of Thirsk | 6b2ff3fcb |
| ht_attackindarys | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the door of Thirsk | 6b2ff3fcb |
| ht_attackrethan | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the door of Thirsk | 6b2ff3fcb |
| ht_minecure | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the door of Thirsk | 6b2ff3fcb |
| ic1_marshmerrow | 1 | Runner: the character was wanted from earlier plans, and the greeting for outlaws answered (INFO 26088221171563722505) | 3a56a39b5 |
| il_gnisisblight | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock | 6b2ff3fcb |
| il_talostreason | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock | 6b2ff3fcb |
| mg_paydues | 100 | Plan: another line answered and writes the same stage | 42f4ce705 |
| ms_battlebots1 | 60 | Runner: the character had 1000 gold, so the bet itself was taken; the plan expects the line for too little gold | 42f4ce705 |
| ms_trerayna_bounty | 50 | Runner: the corpse was the character's own kill. The last blow had landed and counted, the character fell in the same fight, and the second try waited for another living Trerayna (from the row and the code) | 6628397ba |
| mt_db_assernerairan | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose at Lake Fjalding (`lairdoor`, BM_Trial 100) is off | 6b2ff3fcb |
| mt_grandmaster | 20 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose at Lake Fjalding (`lairdoor`, BM_Trial 100) is off | 6b2ff3fcb |
| tg_ss_generosity2 | 55 | Runner: what the plans before it had left behind (judged from the row) | 42f4ce705 |
| tr_dbattack | 30 | Runner: the character was wanted from earlier plans | 3a56a39b5 |
| tr_shrinedead | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose is off until a later stage: the mine door of Raven Rock | 6b2ff3fcb |
| tt_balur | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose at Lake Fjalding (`lairdoor`, BM_Trial 100) is off | 6b2ff3fcb |
| tt_compassion | 10 | Runner: what the plans before it had left behind (judged from the row) | none needed: passed alone |
| tt_curingtouch | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose at Fort Frostmoth (a note, `oddrumorscript`) is off | 6b2ff3fcb |
| tt_galomdeus | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose at Fort Frostmoth (a note, `oddrumorscript`) is off | 6b2ff3fcb |
| tt_mawia | 10 | Runner: the trip never began. Its script line needs a thing in the cell that is switched on, and the one it chose at Fort Frostmoth (a note, `oddrumorscript`) is off | 6b2ff3fcb |
| tt_rilmsshoes | 100 | Runner: what the plans before it had left behind (judged from the row) | 42f4ce705 |

## The rest

| quest | stopped at | why |
|---|---|---|
| mv_runawayslave | 90 | The original game too: `reeh_jahscript` does not write 90. The quest still ends: the new plan goes on by 97 to 100 (not played) |
| ms_blackdart | 100 | No verdict: the page fell back from WebGPU to WebGL2 (`failed-this-tab:wgsl-miss`) |

**mv_runawayslave 90, line by line.** `reeh_jahscript` first leaves when `GetCurrentAiPackage` is not 3, and only then looks at `OnDeath`. A dead actor has no
AI package any more when `OnDeath` comes, so stage 90 is never written. That is the engine's rule in single player too (`aiextensions.cpp`,
`OpGetCurrentAIPackage`: -1 once the death animation has ended).

## The 17 plans with nothing to play

Checked with a scan of its own over every dialogue result and every script of the three master files, comments left out: which journals
are written anywhere? There are 758 journals, and exactly 15 of them are never written.

| journal | proof |
|---|---|
| dwarvenmystery | no writer, nobody asks for it. Its only text is a developer's note ("MAYBE put topics about this here") |
| fg_sanit, ht_killneloth, mt_writneloth, il_taxesbaladas, il_traitorcoven, tg_missionreport, hr_orethisisters, ic10_manis | journal texts exist; no line or script writes them, nobody asks for them |
| hr_guardmanor, ms_barbarianbooks, ms_liar | no writer, no text, nobody asks for them |
| ic14_mossanon | no writer; one line under "mossanon" asks for it and can never be said |
| mg_telvanni | no writer; 7 conditions ask for it. The quest players know, Trebonius and the Telvanni councilors, is mg_killtelvanni |
| tr08_hlaalu_ravani | no writer; one greeting in Tribunal asks for it |

**Two of the 17 were listed wrongly.** Retail lines do write them, at a number that has no journal text, so the plans saw no stage:

- **ic12_dinner_not:** Iulus Truptor's greeting, answer 2 ("I can't seem to get publicans to donate"), INFO 2873611553262285022, writes 1. He then wants a day to pass.
- **ms_bouncer_galms:** Galms Seles, "game of shells", answer 1, INFO 67064490254354737, writes 50. Hession then pays 1000 gold.

Neither has been played in a browser. Both have steps in the plans since a45cbccd1. `server/test/textlessstage.test.ts` plays both on the retail dialogue: the server keeps the number, and the next line follows from it.

## The plans left over from the first slice

The first slice (110 minutes) ended with 103 plans open: 101 not tried for lack of time, and co_2 and va_vampblood waiting to be played alone. The second slice
ended at 01:51 UTC with nothing left to play. Those 103 are in the tables above like the rest.
