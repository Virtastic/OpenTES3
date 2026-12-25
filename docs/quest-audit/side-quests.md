# Side quest audit: Vvardenfell's quests that belong to no faction (2026-12-22)

77 plans of the quest matrix (`misc` preset) and the encounters that have no journal. Ids and stage numbers only; no retail text.
The 13 vampire clan quests (`va_`) are in guilds.md (q-guilds). The `rules_` plans (10) are one line of talk each and are
not listed.

**Read this first: an audit is not a played run.** Only rows that say "run: sNNN" were played, by those scenarios, and each
of them passed when it last ran (2026-12-04, `bada13b8`; s1263 on `4af9ae17`). Such a run plays the parts its row in
`wasm-build/mp-scenarios/JOURNEY.md` names, not every stage listed here. No fix named below has been played.

## What the verdicts mean

| word | meaning |
|---|---|
| run: sNNN | a two-player scenario played it and passed when it last ran |
| test | `server/test/questaudit-imperial-misc.test.ts` finds nothing on the retail data that a stranger, a friend or the sim peer can take away: every speaker and kill target forks or stands up again, every item has a source for each character, every stage script runs on the character's own client |
| read | dialogue results, conditions and scripts were read, nothing was found. No test, not played |
| fixed N | finding N (`docs/sp-with-friends/`) broke it. A test failed before the fix and passes after it. Not played |

- **stages**: every stage the journal has. All were read, with what sets them.
- **needs**: "own kill" = a player's blow forks the fight, so each killer has their own body and their own death on record.
  "shared fight" = AI Fight 80 or more: one fight for all, the kill counts for everybody who fought, and it stands again later.
- **party**: a member who did not do the step. "test" since 2026-12-23 also stands for: a leader and a friend played every
  line on the server and the retail tables, the friend gone over each step in turn (`server/test/friendreward.test.ts`). Four of Tribunal's quests
  ([main-tribunal-bloodmoon.md](main-tribunal-bloodmoon.md)) did not reach their end there, because the model runs no scripts or insists on the plan's own line (by reading, a player goes on): `ms_barbarianbook`,
  `ms_barbarianbookc`, `ms_battlebots2`, `ms_bouncer`. **strangers**: another player on the same quest, in the same place, at the same time.
- A relog or a server restart in the middle was read for every script that keeps a state of its own. Quest NPCs that wait for
  their player across a relog are finding 414.

## Checked over every side quest at once

- **Who dialogue moves.** No side quest's dialogue result enables, disables, moves, locks or unlocks a placed object that is
  not per character. (Checked with a throwaway script on the retail tables. The four exceptions in the whole game are three
  `SetHealth` lines in Tribunal and Bloodmoon, and J'Saddha's `AiTravel` in a Hlaalu quest.)
- **Who scripts show.** Every actor a client-class script shows is per character (`server/test/shownactors.test.ts`, findings
  643 and 644).
- **What a quest asks for.** Every item a stage asks for is loose, in a chest, given by dialogue, or on a body each killer has for
  themselves. None depends on a shop's shared stock.
- **A speaker nobody meant to kill.** 44 speakers are in no quest table. If a creature kills one of them, they are gone for
  everybody for 72 game hours. A player's own blow never does that. Read only, judged unlikely: six of them stand outdoors.

## Travellers, pilgrims, camps and escorts: mv_ (30)

| quest | stages | needs | solo | party | strangers | notes and open questions |
|---|---|---|---|---|---|---|
| mv_3_charming | 90, 100, 120, 130, 140 | 1 speaker; own kill: nels llendo | read | read | test | Nels Llendo's move to the Halfway Tavern is per character |
| mv_abusedhealer | 10, 30, 35, 40, 50, 60, 70, 75, 80, 85 | 2 speakers; own kill: sosia caristiana; 1 item; escort | read | read | test | escort: 414, 496 |
| mv_angrytrader | 5, 10, 20, 23, 25, 30, 100, 105, 110 | 1 speaker; shared fight: alvur hleran, dondir; 1 item | read | read | test | the glass is in a chest: own copy each |
| mv_banditvictim | 10, 20, 25, 30, 40, 50, 60, 100, 105, 110, 120 | 2 speakers; 2 items | read | read | test |  |
| mv_bastard | 10, 100, 105, 110 | 2 speakers; own kill: fjol | read | fixed 642 | test | fixed 642: killing Fjol for a friend counted twice, and the quest asks for exactly 1. s1892 plays it; not run yet |
| mv_bountyhunter | 10, 20, 30, 40, 50, 60, 65, 70, 80, 90, 100, 110, 120, 130, 140 | 3 speakers | read | read | test |  |
| mv_bugrol | 10, 20, 25, 30, 35, 40, 100 | 2 speakers; 1 item | read | read | test |  |
| mv_cultistvictim | 10, 15, 20, 30, 35, 40, 45, 46, 50, 100, 110 | 2 speakers; own kill: malexa | read | read | test |  |
| mv_deadtaxman | 10, 20, 30, 40, 45, 46, 48, 50, 60, 70, 80, 85, 90, 100 | 3 speakers; own kill: foryn gilnith; 2 items | read | read | test |  |
| mv_fakeslave | 10, 20, 25, 40, 45, 50, 55, 60, 70, 80, 90, 100, 110 | 4 speakers; own kill: tul | read | read | test | Tul is an own copy (414, 496) |
| mv_innocentashlanders | 10, 20, 30, 40, 45, 46, 47, 50, 60, 70, 75, 80, 85, 100, 105, 110, 115 | 4 speakers; 1 item | read | read | test | the hides come by dialogue: no stock to run out |
| mv_lostring | 10, 20, 30, 40 | 1 speaker; 1 item | read | read | test |  |
| mv_missingcompanion | 10, 15, 20, 25, 30, 31, 35, 36, 40, 50, 60, 70 | 2 speakers; own kill: drerel indaren | read | read | test |  |
| mv_monsterdisease | 10, 20, 30, 40, 46, 47, 48, 49, 50, 60, 70 | 1 speaker; own kill: din | read | read | fixed 497 | fixed 497 (Din is Respawn-flagged). His cure: 480, not in this branch |
| mv_outcastashlanders | 10, 20, 25, 30, 40, 60, 70, 100, 102, 105, 110 | 2 speakers; own kill: emul-ran, kashtes ilabael; 1 item | read | read | test | Emul-Ran alone carries the 10 hides: his body is each killer's own copy |
| mv_paralyzedbarbarian | 10, 20, 40, 50, 60, 65, 100, 110 | 1 speaker; 1 item | run: s1270 | read | run: s1270; test | 65: the cure counts on the player's own copy (480, not in this branch) |
| mv_poorpilgrim | 10, 20, 23, 24, 25, 30, 35, 90, 100, 110, 120 | 1 speaker; own kill: fonus rathryon | read | read | test |  |
| mv_recoverwidowmaker | 10, 20, 30, 40, 50, 60, 70, 80, 90 | 1 speaker; own kill: botrir, iveri llothri; 1 item; escort | read | read | test | Botrir's end: 414, 496 |
| mv_richpilgrim | 10, 20, 30, 40, 50, 60, 95, 100, 120, 130 | 1 speaker; own kill: viatrix petilia | read | read | test |  |
| mv_richtrader | 10, 20, 25, 80, 90, 100, 105, 110, 120 | 1 speaker; own kill: guar_rollie_unique, teris raledran | read | read | test | open, low: the guar Rollie follows Teris by his record, so he stays with the shared Teris and does not walk with the player's copy. The reward only asks that he is alive |
| mv_runawayslave | 10, 20, 30, 35, 36, 90, 97, 100, 103, 105, 120, 130, 140 | 3 speakers; own kill: reeh_jah | read | read | test | Reeh-Jah is an own copy (414, 496) |
| mv_skoomacorpse | 10, 15, 20, 30 | 1 speaker; 1 item | read | read | test |  |
| mv_slavemule | 10, 20, 30, 65, 75, 95, 100, 101, 102, 103, 105, 108, 109, 110, 111, 112, 113, 114, 115 | 4 speakers; own kill: im_kilaya, rabinna, vorar helas; 1 item | fixed 645 | fixed 496 | test | fixed 496 (a friend who only walked along lost the start). Fixed 645 with 482 (nobody could open Rabinna's body, so the 20 moon sugar of the death script were lost) |
| mv_strayedpilgrim | 10, 15, 20, 21, 24, 25, 26, 27, 28, 29, 30, 40, 43, 45, 48, 90, 100, 110, 115 | 2 speakers; own kill: edras oril, thoronor; shared fight: kagouti_mating | read | read | test | the pilgrim's invisibility is mirrored to the other clients |
| mv_thieftrader | 10, 15, 20, 25, 30, 35, 90, 100, 105 | 3 speakers; 5 items | read | read | test | open, low: the second Lucan (stage 90) is placed once by a script and is gone after 15 min or a relog; 481 brings back kill targets only. 100 and 105 (Yak) do not need him |
| mv_traderabandoned | 10, 20, 30, 40, 50, 60, 70, 90, 100, 110 | 1 speaker; own kill: pemenie; escort | read | read | test | escort: 414, 496 |
| mv_traderlate | 10, 20, 30, 40, 100 | 2 speakers; 1 item | read | read | test | the shirts come by dialogue: no stock to run out |
| mv_tradermissed | 10, 15, 20, 30, 40, 90, 95, 100, 110, 130 | 2 speakers; own kill: paur maston; escort | read | read | test | escort: 414, 496 |
| mv_victimromance | 10, 20, 30, 40, 50, 60, 100, 105, 110, 115 | 4 speakers; 2 items | read | read | test |  |
| mv_wanderingpilgrim | 10, 20, 30, 40, 90, 100, 110 | 1 speaker; own kill: nevrasa dralor | read | read | test |  |

## Side quests: ms_, Ahnassi, Fast Eddie (24)

| quest | stages | needs | solo | party | strangers | notes and open questions |
|---|---|---|---|---|---|---|
| fast_eddie | 1 | 1 speaker | read | read | test |  |
| ms_apologies | 1, 5, 7, 10, 100, 110 | 2 speakers; own kill: trebonius artorius; 2 items | read | test | test |  |
| ms_arenimtomb | 10, 50, 100, 110 | 1 speaker; 1 item; escort | run: s1269 | test | run: s1269; test | escort: 414, 496 |
| ms_barbarianbooks | none | none | not playable | not playable | not playable | no stage has a writer in the retail data |
| ms_fargothring | 10, 100 | 1 speaker; 1 item | run: s440, s441, s433, s202 | test | run: s440, s441, s433, s202; test |  |
| ms_gold_kanet_flower | 1, 5, 10, 100 | 1 speaker; 1 item | read | test | test |  |
| ms_hannat | 1, 50, 60, 70, 110 | 2 speakers; escort | read | test | test | escort: 414, 496 |
| ms_hatandskirt | 1, 50, 55, 60, 65 | 1 speaker; 5 items | read | test | test |  |
| ms_hentuspants | 10, 50, 100 | 2 speakers; own kill: hainab lasamsi; 1 item | read | test | test | Hentus walks home for the player who gave the trousers back only |
| ms_jobashaabolitionist | 10, 100 | 1 speaker | read | test | fixed 641 | fixed 641: more than 30 freed slaves are needed, and a slave freed by anybody was gone for all |
| ms_liar | none | none | not playable | not playable | not playable | no stage has a writer in the retail data |
| ms_lookout | 10, 20, 30, 40, 100 | 1 speaker | run: s406, s184 | test | run: s406, s184; test |  |
| ms_nord_burial | 1 | 1 speaker | read | test | test |  |
| ms_nuccius | 1, 100 | 2 speakers | run: s242, s428 | test | run: s242, s428; test |  |
| ms_piernette | 1, 10, 90, 100 | 2 speakers; 1 item | read | test | test |  |
| ms_propylon | 1 | 1 speaker | read | test | test |  |
| ms_ragruzgob | 10, 30 | 1 speaker; 1 item | read | test | test |  |
| ms_trerayna_bounty | 1, 50 | 1 speaker; own kill: trerayna dalen | read | test | test |  |
| ms_umbra | 10, 20, 30, 40, 50, 60 | 3 speakers | run: s1267 | test | run: s1267; test |  |
| ms_vampirecure | 10, 20, 30, 40, 50 | 1 speaker; shared fight: atronach_frost_gwai_uni, winged twilight_grunda_ | read | test | test | the statue's two guards fight in the shared world, the kill counts for all who fought |
| ms_vassirdidanat | 100, 110, 120 | 3 speakers | read | test | test |  |
| ms_whiteguar | 10, 20, 30, 40, 50, 60, 65, 70, 80 | 1 speaker; 1 item | read | test | test | the guar leads each player as an own copy (414). At 70 the script hides and shows it every frame: such pairs are dropped before they are sent |
| romance_ahnassi | 1, 30, 32, 33, 37, 40, 42, 45, 50, 60, 65, 70, 75, 80, 81, 82, 83, 85, 87, 90, 95 | 3 speakers; own kill: daren adryn; 4 items | run: s1268 | fixed 642 | run: s1268; test | fixed 642: Daren Adryn and J'Dhannar, exactly 1 dead each. s1268 plays the first arc |
| romance_ahnassi_a | 1 | 1 speaker | read | read | test |  |

## Towns: town_ (16)

| quest | stages | needs | solo | party | strangers | notes and open questions |
|---|---|---|---|---|---|---|
| town_ald_bevene | 1, 3, 5, 10 | 1 speaker; own kill: ienas sarandas; 1 item | read | fixed 642 | test | fixed 642: asks for exactly 1 dead Ienas Sarandas. His clothes are quest items: every character finds them on him |
| town_ald_bivale | 1, 3, 5, 10 | 1 speaker; own kill: ienas sarandas; 2 items | read | fixed 642 | test | fixed 642: asks for exactly 1 dead Ienas Sarandas. His clothes are quest items: every character finds them on him |
| town_ald_daynes | 1, 3, 5, 10 | 1 speaker; own kill: ienas sarandas; 2 items | read | fixed 642 | test | fixed 642: asks for exactly 1 dead Ienas Sarandas. His clothes are quest items: every character finds them on him |
| town_ald_ienas | 1 | talk | read | read | test | talk only |
| town_ald_llethri | 1, 3, 5, 10 | 1 speaker; own kill: ienas sarandas; 1 item | read | fixed 642 | test | fixed 642: asks for exactly 1 dead Ienas Sarandas. His clothes are quest items: every character finds them on him |
| town_ald_tiras | 1, 3, 5, 10 | 1 speaker; own kill: ienas sarandas; 1 item | read | fixed 642 | test | fixed 642: asks for exactly 1 dead Ienas Sarandas. His clothes are quest items: every character finds them on him |
| town_aldruhn | 5, 10, 15, 20, 25, 35, 40, 45, 50, 52, 55, 57, 60, 62, 65, 67, 70, 72, 75, 76, 77, 78, 79 | 1 speaker; 4 items | read | read | test |  |
| town_balmora | 1, 3, 5, 10, 15, 20, 27, 29, 30, 35 | 6 speakers; own kill: madrale thirith, marasa aren, sovor trandel, thanelen velas, vadusa sathryon | read | fixed 642 | test | fixed 642: the five Camonna Tong thugs are asked for as exactly 1 dead each |
| town_sadrith | 1, 5, 6, 8, 10, 15, 20, 30, 35, 50, 55, 60, 65, 70, 75, 80, 85, 90, 100, 105, 110 | 3 speakers; own kill: uleni heleran; shared fight: gateway_haunt | read | fixed 642 | test | fixed 642: Uleni Heleran, exactly 1 dead. Open, low: the ghost is Respawn-flagged, so one kill (stage 8, optional) hides it from all until the server stands it up again |
| town_sadrith_expert | 1 | own kill: uleni heleran | read | fixed 642 | test | fixed 642: Uleni Heleran, exactly 1 dead |
| town_tel_vos | 1, 5, 10, 13, 15, 20, 25, 30, 35 | 1 speaker | read | read | test |  |
| town_tel_vos_ashur | 1, 5 | 1 speaker | read | read | test |  |
| town_tel_vos_he | 1 | talk | read | read | test |  |
| town_tel_vos_she | 1 | talk | read | read | test |  |
| town_tel_vos_wise | 1 | 1 speaker | read | read | test |  |
| town_vivec | 1, 5, 10, 15, 20, 25, 50, 55 | 23 speakers | read | read | test |  |

## Daedric shrines: da_ (7)

**party** is "test" since 2026-12-23: a leader and a friend played every line of these seven on the server and the retail tables,
with the friend gone over each step in turn, and the friend finished alone. It found 1619 (the netch of
Sheogorath's quest); reading the scripts beside it found 1618 (Malacath) and 1850 (Mehrunes Dagon).
**strangers**: `server/test/strangershrines.test.ts` sends ten people who do not know each other to each of 32 places (the shrines, the pilgrimages, the artifacts and what else there is one of), each on their own step, some leaving in the
middle of the talk. Both are models of the browser's side: no page was open, and no script of the game ran in them.

| quest | stages | needs | solo | party | strangers | notes and open questions |
|---|---|---|---|---|---|---|
| da_azura | 10, 20, 25, 30, 40 | 1 speaker; shared fight: golden saint_staada; 1 item | run: s1262 | test | run: s1262; test |  |
| da_boethiah | 10, 20, 30, 40, 45, 50, 60, 61, 70 | 3 speakers; own kill: duma gro-lag; 1 item | run: s1265 | test | run: s1265; test |  |
| da_malacath | 10, 20, 30, 40, 50, 60, 70 | 1 speaker; own kill: farvyn oreyn | run: s1263 | test | run: s1263; test | the statue's own count after a relog is in s1263 |
| da_mehrunes | 10, 20, 30, 40 | 1 item | run: s1261 | test | run: s1261; test |  |
| da_mephala | 10, 20, 30, 40, 50, 55, 57, 60 | 1 speaker; own kill: balyn omavel; 1 item | run: s1266 | test | run: s1266; test |  |
| da_molagbal | 10, 20, 30 | shared fight: daedroth_menta_unique | run: s1260 | test | run: s1260; test |  |
| da_sheogorath | 10, 20, 30, 40, 50, 55, 60, 70 | 1 speaker; shared fight: netch_giant_unique; 1 item | run: s1264 | test | run: s1264; test | one retail script (da_bullnetchscript) is attached to nothing and never runs |

## Encounters without a journal

| what | solo | party | strangers | notes and open questions |
|---|---|---|---|---|
| Slaves: free them with the key (153 placed) | read | read | fixed 641 | the one you freed is gone for you alone. A slave already hidden in the saved world of the live server is not brought back |
| Slaves bought from Savile Imayn (6 names) | fixed 640 | read | fixed 640 | the sale is kept over a relog; needs the engine half of finding 499 too. s1891 plays the sale, the freeing and the relog for two strangers; it has not been run |
| Friend's kill of a target you already killed | n/a | fixed 642 | n/a | characters whose count is already 2 are not repaired |
| The Sandas tomb's cursed chest | fixed 643 | fixed 643 | fixed 643 | that the risen guardians then take the order to fight was only read |
| Tarhiel, the falling wizard | fixed 644 | fixed 644 | fixed 644 | only wrong once script classes are on. One event for everybody near: a player who comes after another's fall finds the body, or sees him drop without the platform (finding 027) |
| Creeper, the talking mudcrab | read | read | read | the purse is per character; what players sell them stays in one shared stock. A player who kills one loses it alone |
| Drulene Falen's guar | read | read | read | an own copy follows each player (414) |
| Master trainers | read | read | read | no quest, no shared state found. Training itself is s431 and s1240 |
| Propylon indices and chambers | read | read | read | each index is a loose item, so one per character. The chambers are s1244 |

## Not looked at

- The Mournhold side quests in the `ms_` namespace: they are Tribunal plans and are in main-tribunal-bloodmoon.md (q-main).
- How the scenes look on screen, walking routes of escorts, voice lines, and timing under load.
