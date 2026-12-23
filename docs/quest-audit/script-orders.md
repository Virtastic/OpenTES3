# Every script that orders an NPC: with script classes off, and on

Finding 184, for the decision on `[sharing] scriptClasses` (OFF is live today). Made 2026-12-23 from the retail files: every script, also started
ones, of Morrowind, Tribunal and Bloodmoon that uses `AiFollow`, `AiEscort`, `StartCombat` or `ForceGreeting`. No script uses the `...Cell` forms.
192 scripts. A dialogue line's own orders are not here; they work in both settings (finding 1431 was their gap).

## Short answer

**Turn it ON if the runs with it on pass.** Every order a script gives to somebody who stands in the world was accepted with ON (model, 381 order lines).
With OFF two quests stop, `CO_10` and `BM_WolfGiver`: the dead do not rise (tested on the server). In others a scene does not play, though the quest can end.
No quest in the list stops with ON only. **What speaks against ON:** all live play so far was with OFF, and no quest of this list has been seen in a
browser with ON on this release yet; `b2orders-on` plays the first ones. The gate rehearsal of 2026-12-22 (`fa9f1157`) ran with ON: 34 of 40
scenarios passed, five failed because the free demo has no class table (they pass with OFF), and s131 failed with ON and OFF.

- **154 scripts work in both settings.**
- **38 work only with ON.**
- **None is broken in both** any more. One was: Hroldar the Strange, `CO_9a` (finding 1463; both halves are fixed, not built yet).

**How each row is known:** 22 by a browser, 80 by the model, 90 by reading alone.
- **browser:** a scenario that names this script passed in the sweeps of 2 to 4 December, with the setting shown. Weak evidence: the builds are older, and a
  scenario may set a stage itself or only mention the script. "(seen: 100, OFF)" is the solo row of tonight's run, in which the test's own blow does the killing.
- **model:** the real server with the retail tables; the order was sent as a page sends it, and what reached the sim peer was looked at. It shows that the
  order arrives, not how the scene looks. "Model ON" alone means that the order was refused or never sent with OFF.
- **What the player sees, and whether the quest ends, is by reading** wherever no browser is named.

## Per quest: does it stop?

| quest | with OFF | with ON | known by |
|---|---|---|---|
| `CO_10` the spriggans' grove | **stops at 10 or 20.** Each must rise twice (`Resurrect`), and the server refuses that | goes on | model: `bloodmoon-rises.test.ts` passes with ON, and with only the switch changed she does not rise. What the screen shows then was not seen; s2172 without the switch reports it |
| `BM_WolfGiver` the cure | **stops at 110.** The innocent must rise and die again; the count stays at one | goes on | the same refusal; the rest by reading. s1465 plays it with ON, not run on this release |
| `BM_WildHunt`, Heart-Fang, and other fights a script begins **once** (about 50 scripts, finding 1378) | end, but after a death, a Recall or a reload the opponent stands calm for good; the player must strike first | the server sets him on the player again | test of the mechanism with ON (`questfightleft1378.test.ts`), OFF by reading; s2158 plays Karrod's |
| `CO_9a`, Carnius's side | stopped at 20 before finding 1463; goes on with both halves of the fix | stopped as well; fixed with the peer's half | tests for both halves of the cause; the row `co_9a` is replayed |
| `CO_8` Stalhrim | does not end by itself: Coventina does not fight Graring. The player can kill either | goes on | reading; the orders in the model |
| `CO_12` Falco's side | the assassins stand idle; ends when the player strikes them | goes on | the same |
| `CO_12a` Carnius's side | stage 30 never comes; ends by the player's own arrow (40) | goes on | the same |
| `HR_CowardDisgrace` | the two do not fight; ends when the player kills one | goes on | the same; the kill seen in a browser with OFF |
| `BM_Beasts`, `MS_WhiteGuar`, `BM_Trial`, `BM_SkaalAttack`, `TR_Champion`, `MV_SlaveMule` and the other quests of the rows "only with ON" | end; a companion or a fight between NPCs is missing | goes on | the rows below |
| `CO_6`, `CO_6a`, `BM_BearHunt1`, `TR_ShrineDead`, `MS_Adulterer` | **do not stop**, against what the staff card said | go on | model for the walks with OFF; no browser run with OFF |

**Why the last row changed:** the staff card and [script-classes-on-off.md](script-classes-on-off.md) said that a script's `AiTravel` is dropped with OFF.
It is not. The page sees the walk its script ordered and asks for it, the server lets it through without a conversation, the NPC walks, and the
arrival is told back (`scriptwalksoff1461.test.ts`; the same road as Fargoth's lookout, s184, which passed on 2 to 4 December).

**Who is stuck in the first two already** goes on by themselves once the switch is on (finding [1464](../sp-with-friends/1464-dead-since-the-classes-were-off.md)).

## How an order travels

| order | OFF | ON |
|---|---|---|
| `StartCombat Player` | arrives, as a fight with the **shared** NPC in front of everybody. A private copy is used if there is one. Five a minute for each player | a private copy fights |
| `StartCombat <NPC>` | nothing is sent. Works only if the peer's own copy of the script gets there, for example if it asks nothing of the journal | the peer is told |
| `AiFollow` / `AiEscort Player` | refused, unless it comes within five seconds of a talk with that NPC | a private copy follows |
| `AiFollow <NPC>` | nothing is sent | the peer is told |
| `AiTravel` | arrives | arrives |
| `ForceGreeting` | on the player's own page | the same |
| `Resurrect`, `Cast`, `SetHealth`, `SetFight` | dropped by the server | arrive |

**One blemish with ON, by reading:** a walk that ends in the next outdoor cell is done as a jump. The only script that waits for such a walk is Rolf's
(`BM_BearHunt1`): he jumps about 1,500 units, and goes on once the player has been 500 units away from him and back. s2066 plays it, not run yet.

## The rows


### Scripts that order somebody to follow or lead (21)

| script | on whom | order | verdict | with OFF the player sees | does the quest end with OFF | known by |
|---|---|---|---|---|---|---|
| `baladascenturion` | centurion_shock_baladas, centurion_shock_baladas | AiFollow player | **only with ON** | Baladas's centurion comes to life in his house and stands there: the reward does not follow | yes (`HT_DahrkMezalf` ended before it) | model ON |
| `beastbearscript` | bm_bear_be_unique | StartCombat bm_riekling_be_unique1; AiFollow player | **only with ON** | the healed bear stays where it is, and it does not set upon the riekling | yes: the stone asks for 50, not for the bear | model ON |
| `chargenwalknpc` | chargen boat guard 2 | AiEscort player | works | the ship's guard: each player's own page, by design | - | browser: s183 OFF, s405 OFF, s900 OFF |
| `colonyhroldar_b` | hroldar the strange_b | AiEscort player; ForceGreeting; StartCombat player | works | fixed, finding 1463: before it he led you to his first halt and stood there, in both settings | yes, with 1463 | model ON/OFF/OFF |
| `dulniscript` | urvel dulni | ForceGreeting; AiFollow player | works | her two steps to the shrine arrive; the follow order after them is not needed, her next line ("can we return to the Temple now?") gives it | yes | model ON; model OFF (walks) |
| `edras_oril` | edras oril | ForceGreeting; AiFollow thoronor | works | he goes to Thoronor: the script asks nothing of the journal, so the peer's own copy runs the line | yes | model ON |
| `eleedalscript` | eleedal_lei | AiFollow player | works | as the slaves | yes | model ON |
| `example_npc_stuff` | started script | ForceGreeting; AiFollow player; StartCombat ken | works | an example of the authors, placed nowhere | - | reading |
| `fightfieryra` | fieryra | StartCombat bethes sarothril; StartCombat drores arvel; AiFollow fore paw | works | runs on the peer in both settings | - | reading |
| `gaminscript` | gamin girith | AiFollow gidar verothan; StartCombat player | **only with ON** | he does not come along with Gidar Verothan | yes: 30 asks for Gidar alone | browser: s861 ON; model ON/OFF |
| `jsaddhascript` | j_saddha | AiFollow galyn arvel | **only with ON** | 70 is written at Galyn Arvel; he does not walk on with her | yes | model ON |
| `krishscript` | bm_riekling_krish_uniqu | AiFollow player; ForceGreeting | works | the order comes about two seconds after his line: inside the five seconds in which a follow is believed. Who has a slow page can miss it | yes | model ON |
| `mitannescript` | mitanne limax | AiFollow karrod | **only with ON** | her walks arrive; she does not follow Karrod to the duel | yes | model ON |
| `rabinna_death` | rabinna | ForceGreeting; AiFollow im_kilaya | **only with ON** | 114 is written and she greets; she does not walk to Im-Kilaya | yes | model ON |
| `sabinusscript` | sabinus oranius | AiFollow gidar verothan; StartCombat player | **only with ON** | he does not come along with Gidar Verothan | yes | model ON/OFF |
| `sasonscript` | sason | AiFollow sason; ForceGreeting | **only with ON** | he greets; Malexa does not go to him | yes (seen: 100, OFF) | model ON |
| `slavescript` | s'vandra, dahnara, meer and 151 more | AiFollow player | works | the order comes right after the slave's line, so it is believed | yes | browser: s213 ON, s862 ON; model ON |
| `swimmerscript` | bm_horker_swim_unique | AiEscort player | **only with ON** | the horker says hello (50) and does not swim ahead | yes: who finds the cave alone gets 70 | model ON |
| `tarenscript` | taren andoren | StartCombat player; ForceGreeting; AiFollow velyna seran | works | his four walks arrive (30). He does not go on with Velyna Seran after them | yes | model ON/OFF; model OFF (walks) |
| `trackerscript` | active_bm_tracker1 | ForceGreeting; AiFollow player | **only with ON** | all their walks arrive. Rolf does not follow after the third, and two strangers on the hunt pull at one Rolf | yes | model ON; model OFF (walks) |
| `whiteguarscript` | guar_white_unique | AiEscort player | **only with ON** | the guar stands still and does not lead the way | yes: who finds Ashamanu without the guar gets 65, which counts as 60 | model ON |

### Scripts that set one NPC on another (46)

| script | on whom | order | verdict | with OFF the player sees | does the quest end with OFF | known by |
|---|---|---|---|---|---|---|
| `attack_slave` | vorar helas | StartCombat rabinna | **only with ON** | 102 is written, but Vorar Helas does not set upon Rabinna | yes | model ON |
| `avslavehunter` | anes hlaren, sadal doren, garyn girith | StartCombat j_saddha | **only with ON** | the three hunters leave J'Saddha alone | yes | model ON |
| `battlebot1script` | centurion_spider_bbot1, centurion_sphere_bbot1 | StartCombat centurion_steam_bbot2; StartCombat player | works | by reading they fight: the bet's variable is told to the peer, whose own copy starts it. s2064 says they do not, and has not run. The player cannot get to them (a force field that blocks, until MS_BattleBots2): a lost fight ended the quest, finding 1478 | yes | model ON/OFF |
| `battlebot2script` | centurion_steam_bbot2 | StartCombat centurion_sphere_bbot1; StartCombat player | works | as the other robot | yes | model ON/OFF |
| `beastriekscript` | bm_riekling_be_unique, bm_riekling_be_unique1, bm_riekling_be_unique2 and 3 more | StartCombat bm_bear_be_unique | **only with ON** | the rieklings do not set upon the bear; they fight the player | yes | model ON |
| `bill_fg_hrelvesuu` | daedroth_fg_nchur | StartCombat larienna macrina | **only with ON** | the daedroth fights the player, not Larienna Macrina who came along | yes | model ON |
| `bill_fg_nchurdamz_centurions` | centurion_sphere_nchur, centurion_spider_nchur, centurion_steam_nchur | StartCombat larienna macrina | works | runs on the peer in both settings | - | reading |
| `bill_mt_writbaladas` | baladas demnevanni | StartCombat ragash gra-shuzgub | works | nothing of the journal is asked: the peer runs the line | yes (seen: 100, OFF) | model ON |
| `botrirscript` | botrir | StartCombat iveri llothri; ForceGreeting | works | nothing of the journal is asked: the peer runs the line (seen in a server log, OFF) | yes, with finding 1460 (played: s2169 passed on 60271e3a, 2026-12-23) | model ON; browser |
| `cent_fab_attack` | centurion_steam_c_l | StartCombat fabricant_hulking_c_l | works | runs on the peer in both settings | - | reading |
| `colonyassassin` | started script | StartCombat falco galenus; StartCombat baslod | **only with ON** | nobody attacks Falco: Baslod, Capiton and Cimber stand idle | `CO_12`: yes, if the player strikes Capiton and Cimber. `CO_12a`: 30 never comes, 40 by the player's own arrow does | model ON |
| `colonycoventina` | coventina celata | StartCombat graring; StartCombat aenar; StartCombat hidar | **only with ON** | she does not fight Graring and his two friends | `CO_8`: only if the player kills her (20) or Graring (150) | model ON |
| `colonygraring` | graring | StartCombat coventina celata; StartCombat player | **only with ON** | as above; all three do attack a player who strikes him | as above | model ON/OFF |
| `colonywolf_hroldar` | bm_wolf_hroldar | StartCombat tirvel balen | **only with ON** | the wolves leave Tirvel Balen alone | yes: the player can kill him (60) | model ON |
| `drathasthugscript` | alam merys, melur savil | StartCombat player; StartCombat dilborn | **only with ON** | Drathas's thugs do not set upon Dilborn; they do attack the player | yes, but Dilborn dies only by the player's hand | model ON/OFF |
| `drenslaveowners` | manos othreleth, aebondeius jucanis, hrargal the crow and 2 more | StartCombat hides_his_foot; StartCombat player | **only with ON** | the owners do not set upon Hides-His-Foot. They do attack the player who frees the others | yes | model ON/OFF |
| `fab_attack_1` | fabricant_hulkin_attack | StartCombat guard_highord_attack | **only with ON** | the fabricants of the plaza fight the player, not the High Ordinators | yes | model ON |
| `fab_attack_2` | fabricant_verm_attack | StartCombat guard_helseth_attack | **only with ON** | the same, with Helseth's guards | yes | model ON |
| `fab_cent_attack` | fabricant_hulking_c_l | StartCombat centurion_steam_c_l | works | runs on the peer in both settings | - | reading |
| `fightbethes` | bethes sarothril | StartCombat fore paw; StartCombat fieryra | works | runs on the peer in both settings | - | reading |
| `fightbovkinna` | bovkinna | StartCombat salvas areleth; StartCombat daral thireloth | works | runs on the peer in both settings | - | reading |
| `fightbrelda` | brelda quintella | StartCombat kardryn | works | runs on the peer in both settings | - | reading |
| `fightclendil` | clendil | StartCombat salvas areleth; StartCombat daral thireloth | works | runs on the peer in both settings | - | reading |
| `fightdaral` | daral thireloth | StartCombat clendil; StartCombat bovkinna | works | runs on the peer in both settings | - | reading |
| `fightdomba` | domba | StartCombat endroni dalas; StartCombat uresa omoril | works | runs on the peer in both settings | - | reading |
| `fightdroresarvel` | drores arvel | StartCombat fore paw; StartCombat fieryra | works | runs on the peer in both settings | - | reading |
| `fighteigma` | eigma | StartCombat nals indrano | works | runs on the peer in both settings | - | reading |
| `fightendroni` | endroni dalas | StartCombat gnaw tooth; StartCombat domba | works | runs on the peer in both settings | - | reading |
| `fightforepaw` | fore paw | StartCombat drores arvel; StartCombat bethes sarothril | works | runs on the peer in both settings | - | reading |
| `fightgnaw_tooth` | gnaw tooth | StartCombat endroni dalas; StartCombat uresa omoril | works | runs on the peer in both settings | - | reading |
| `fightgnawtooth` | started script | StartCombat endroni dalas; StartCombat uresa omoril | works | the greeting opens (also runs on the peer) | yes | reading |
| `fightkardryn` | kardryn | StartCombat brelda quintella | works | runs on the peer in both settings | - | reading |
| `fightnals` | nals indrano | StartCombat eigma | works | runs on the peer in both settings | - | reading |
| `fightsalvas` | salvas areleth | StartCombat clendil; StartCombat bovkinna | works | runs on the peer in both settings | - | reading |
| `fighturesa` | uresa omoril | StartCombat gnaw tooth; StartCombat domba | works | runs on the peer in both settings | - | reading |
| `plaguehallrat1a` | started script | StartCombat nerile andaren | works | the same in both: a scripted fight between a rat and Nerile Andaren | yes (seen: 170, OFF) | reading |
| `plaguenerile` | started script | StartCombat rat_plague_hall1a | works | the same in both | yes (seen: 170, OFF) | reading |
| `rigmorscript` | rigmor halfhand | StartCombat rigmor halfhand | **only with ON** | he walks into the ring; the three wolves do not set upon him | only if the player kills him: 105 is written before, but Tharsten says goodbye until Rigmor Halfhand (or all three wolves) are dead, and BM_Draugr begins with him | model ON |
| `sapriusattack` | ordinator wander_ilpe_1, ordinator wander_ilpe_2 | StartCombat saprius entius | works | runs on the peer in both settings | - | reading |
| `skaalwere1script` | bm_werewolf_skaal1a3, bm_werewolf_skaal1e3 | StartCombat skaal_guard_a1 | **only with ON** | the werewolf fights the player, not the guard, and has a man's body on the peer (finding 176) | yes | model ON |
| `skaalwere2script` | bm_werewolf_skaal1b3 | StartCombat skaal_guard_a2 | **only with ON** | the werewolf fights the player, not the guard, and has a man's body on the peer (finding 176) | yes | model ON |
| `skaalwere3script` | bm_werewolf_skaal1c3 | StartCombat skaal_guard_a3 | **only with ON** | the werewolf fights the player, not the guard, and has a man's body on the peer (finding 176) | yes | model ON |
| `skaalwere4script` | bm_werewolf_skaal1d3 | StartCombat skaal_guard_a4 | **only with ON** | the werewolf fights the player, not the guard, and has a man's body on the peer (finding 176) | yes | model ON |
| `skaalwere5script` | bm_werewolf_skaal1f3 | StartCombat horski tallowhand; StartCombat bm_werewolf_skaal1f3 | **only with ON** | the werewolf fights the player, not the guard, and has a man's body on the peer (finding 176) | yes | model ON |
| `skaalwere6script` | bm_werewolf_skaal1g3 | StartCombat alvring whitebeard; StartCombat bm_werewolf_skaal1g3 | **only with ON** | the werewolf fights the player, not the guard, and has a man's body on the peer (finding 176) | yes | model ON |
| `vivecarenascript` | common_ring_01_arena | StartCombat player; StartCombat brethas deras | **only with ON** | the four duels with the player begin. Rothis Nethan and Brethas Deras stand facing each other and do not fight | `HR_CowardDisgrace` only if the player kills one of the two; the others yes (seen: 70 to 100, OFF) | browser: s1180 OFF; model ON/OFF |

### Scripts that set an NPC on the player (53)

| script | on whom | order | verdict | with OFF the player sees | does the quest end with OFF | known by |
|---|---|---|---|---|---|---|
| `abebaalattack` | started script | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody. Six at once: the sixth comes up to a minute later | yes | model ON/OFF |
| `almascript` | almalexia | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody. Six at once: the sixth comes up to a minute later | yes | browser: s716 OFF, s717 OFF; model ON/OFF |
| `alvisteriscript` | alvis teri | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `artoriascript` | gaea artoria | StartCombat player; ForceGreeting | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `barassscript` | active_assassin_unique | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `bill_gts_skeletal_guardians` | skeleton champ_sandas00, skeleton champ_sandas10 | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `bill_mt_writguril` | guril retheran | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | browser: s1163 OFF; model ON/OFF |
| `bill_mt_writmavon` | mavon drenim | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `bill_mt_writoran` | feruren oran | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `bill_synette_jeline` | synette jeline | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `clientscript` | bk_clientlist | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyaenar` | aenar | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyalfbrand` | alfbrand | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyaudmund` | audmund | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonybryngrim` | bryngrim | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyhidar` | hidar | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyormvard` | ormvard | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyseler` | seler favelnim | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `colonyspriggan1` | bm_spriggan_co1 | StartCombat player | **only with ON** | she attacks, but rises neither the first nor the second time | **no: `CO_10` stays at 10 or 20** | model ON/OFF |
| `colonyspriggan2` | bm_spriggan_co2 | StartCombat player | **only with ON** | she attacks, but rises neither the first nor the second time | **no: `CO_10` stays at 10 or 20** | model ON/OFF |
| `colonyspriggan3` | bm_spriggan_co3 | StartCombat player | **only with ON** | she attacks, but rises neither the first nor the second time | **no: `CO_10` stays at 10 or 20** | model ON/OFF |
| `colonyspriggan4` | bm_spriggan_co4 | StartCombat player | **only with ON** | she attacks, but rises neither the first nor the second time | **no: `CO_10` stays at 10 or 20** | model ON/OFF |
| `colonyvalgeir` | valgeir | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `db_assassinscript` | db_assassin1, db_assassin2, db_assassin3 and 2 more | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | reading |
| `dilbornscript` | dilborn | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `drarelandusscript` | drarel andus | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | browser: s212 ON; model ON/OFF |
| `drathasnerusscript` | drathas nerus | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `dravilscript` | dravil indrano | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `eydisscript` | eydis fire-eye | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `gidarscript` | gidar verothan | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | browser: s862 ON; model ON/OFF |
| `heartfanghuntscript` | tharsten heart-fang2 | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `helsethscript` | king hlaalu helseth | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | browser: s714 OFF, s1343 ON; model ON/OFF |
| `hlaaluprisonguard` | ordinator wander_hp | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `hroldarscript` | hroldar the strange | StartCombat player; ForceGreeting | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `ignatiusbbot2script` | script_ignbbot2 | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `journalistcombat` | started script | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `journalistpals` | feranos hlando, veros nerethi, sendel tedas | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `karrodfightstopscript` | tienius delitian, ivulen irano, diradeni farano and 2 more | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody. Six at once: the sixth comes up to a minute later | yes | model ON/OFF |
| `karrodmovement` | started script | StartCombat player | works | the six people make way, and the duel begins by itself | yes | browser: s714 OFF; model ON/OFF; model OFF (walks) |
| `karrodscript` | karrod | StartCombat player; ForceGreeting | **only with ON** | he greets when beaten. If a blow kills him he does not rise for his last words | yes, if he is not killed outright | browser: s714 OFF, s760 OFF, s1343 ON; model ON/OFF |
| `lorbumolscript` | lorbumol gro-aglakh | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `lorkhanheart` | heart_akulakhan | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | browser: s860 ON, s965 ON; model ON/OFF |
| `luciusscript` | saenus lusius | StartCombat player; ForceGreeting | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `lugrubscript` | lugrub gro-ogdum | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `nartiseguards` | drodos galen, rerynea salas, galmir | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `ovisscript` | ovis velas | ForceGreeting; StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `ritualtransform` | started script | StartCombat player | **only with ON** | the innocent dies once and does not rise as a werewolf | **no: `BM_WolfGiver` stays at 110**, no cure | model ON/OFF |
| `spriggan` | bm_spriggan | StartCombat player | **only with ON** | as those of the grove: dead at the first blow, and never lootable | no quest | reading |
| `uupse_bagrum` | started script | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody (also runs on the peer) | yes | browser: s863 ON |
| `venimguardscript` | nidryne redas, bevadar bels, velsa orethi and 7 more | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |
| `wereskaalscript` | bm_werewolf_skaal2a | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | browser: s723 OFF, s724 OFF; model ON/OFF |
| `weretracker2script` | started script | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody (also runs on the peer) | yes | reading |
| `weretrackerstatscript` | skaal_tracker, skaal_tracker2, skaal_tracker3 | StartCombat player | works | they attack; the fight is with the shared NPC, in front of everybody | yes | model ON/OFF |

### Scripts that only open a greeting (`ForceGreeting`) (72)

| script | on whom | order | verdict | with OFF the player sees | does the quest end with OFF | known by |
|---|---|---|---|---|---|---|
| `aeslipscript` | draugr_aesliip | ForceGreeting | works | the greeting opens | yes | reading |
| `ahnianote` | bk_ahnia | ForceGreeting | works | the greeting opens | yes | reading |
| `anoscript` | ano vando | ForceGreeting | works | the greeting opens | yes | reading |
| `balynscript` | balyn omavel, balyn omavel-dead | ForceGreeting | works | the greeting opens | yes | browser: s1266 OFF |
| `barilzarscript` | lich_barilzar | ForceGreeting | works | the greeting opens | yes | browser: s716 OFF |
| `bill_mt_writtherana` | therana | ForceGreeting | works | the greeting opens | yes | reading |
| `cariushuntscript` | falx carius2 | ForceGreeting | works | the greeting opens | yes | reading |
| `cassiusscript` | cassius olcinius | ForceGreeting | works | the greeting opens | yes | reading |
| `colonyapronia` | apronia alfena | ForceGreeting | works | the greeting opens | yes | reading |
| `colonydralora` | dralora favelnim | ForceGreeting | works | the greeting opens | yes | reading |
| `colonyfalco` | falco galenus | ForceGreeting | works | the greeting opens | yes | reading |
| `colonytoralf` | toralf | ForceGreeting | works | the greeting opens | yes | reading |
| `colonyunel` | unel lloran | ForceGreeting | works | the greeting opens | yes | reading |
| `colonyuryn` | uryn maren | ForceGreeting | works, with findings 1474 and 1475 | all his walks arrive (6 for Falco, 10 for Carnius), then he greets. On 60271e3a (s2065, ON) he stood still for Falco and was "there" too early for Carnius | yes, with 1474 and 1475 | model OFF (walks); a browser saw it fail, the mend is not played yet |
| `corprusonpc` | dagoth gares, dagoth gares | ForceGreeting | works | the greeting opens | yes | browser: s445 OFF, s492 OFF |
| `dandrasscript` | dandras vules | ForceGreeting | works | he greets when he is nearly dead. Who kills him with one blow gets no last word: he does not rise | yes | browser: s712 OFF |
| `dandsascript` | dandsa | ForceGreeting | works | the greeting opens | yes | reading |
| `delynascript` | delyna mandas | ForceGreeting | works | the greeting opens | yes | reading |
| `dinscript` | din | ForceGreeting | works | the greeting opens | yes | reading |
| `drerel_indaren` | drerel indaren | ForceGreeting | works | the greeting opens | yes | reading |
| `dulkscript` | bm_riekling_dulk_unique | ForceGreeting | works | the greeting opens | yes | reading |
| `erichscript` | erich the unworthy | ForceGreeting | works | the greeting opens | yes | reading |
| `falurascript` | falura llervu | ForceGreeting | works | the greeting opens | yes | reading |
| `fonus_rathryon` | fonus rathryon | ForceGreeting | works | the greeting opens | yes | reading |
| `freleneacquesscript` | frelene acques | ForceGreeting | works | the greeting opens | yes | reading |
| `gaenor_bscript` | gaenor_b | ForceGreeting | works | the greeting opens | yes | reading |
| `gaenorscript` | gaenor | ForceGreeting | works | he greets when struck. He does not vanish after it (a cast, finding 1376, needs ON); he fights and can be killed | yes, at 40 | reading |
| `gardingscript` | garding | ForceGreeting | works | the greeting opens | yes | browser: s1180 OFF |
| `gavisscript` | gavis velas | ForceGreeting | works | the greeting opens | yes | reading |
| `girasscript` | giras indaram | ForceGreeting | works | the greeting opens | yes | reading |
| `glenmorilraven` | glenmoril_raven | ForceGreeting | works | the greeting opens | yes | reading |
| `glenmorilritual` | glenmoril_witch_altar_2 | ForceGreeting | works | the greeting opens | yes | reading |
| `glenmorilwitchaltar` | glenmoril_witch_altar | ForceGreeting | works | the greeting opens | yes | reading |
| `glenmorilwitchcave` | glenmoril_witch_cave | ForceGreeting | works | the greeting opens | yes | reading |
| `hannatscript` | hannat zainsubani | ForceGreeting | works | the greeting opens | yes | reading |
| `heartfangchangescript` | started script | ForceGreeting | works | the greeting opens (also runs on the peer) | yes | reading |
| `high_fane_alert` | started script | ForceGreeting | works | the greeting opens (also runs on the peer) | yes | reading |
| `hisin_deep_raed` | hisin deep-raed | ForceGreeting | works | the greeting opens | yes | reading |
| `hlormarscript` | hlormar wine-sot | ForceGreeting | works | the greeting opens | yes | reading |
| `huleeyafollow` | huleeya | ForceGreeting | works | the greeting opens | yes | reading |
| `ignatiusscript` | ignatius_flaccus | ForceGreeting | works | the greeting opens | yes | reading |
| `jeannechestscript` | com_chest_02_jeanne_u | ForceGreeting | works | the greeting opens | yes | reading |
| `jeannedoorscript` | in_velothismall_ndoor_01_jeanne | ForceGreeting | works | the greeting opens | yes | reading |
| `jeannescript` | started script | ForceGreeting | works | the greeting opens (also runs on the peer) | yes | reading |
| `karrodguardscript` | royal guard_karrod | ForceGreeting | works | the greeting opens | yes | reading |
| `lucanscript2` | lucan ostorius2 | ForceGreeting | works | the greeting opens | yes | reading |
| `madurafollow` | madura seran | ForceGreeting | works | the greeting opens | yes | reading |
| `manisvirmscript` | manis virmaulese | ForceGreeting | works | the greeting opens | yes | reading |
| `mastriusscript` | mastrius | ForceGreeting | works | the greeting opens | yes | reading |
| `mercenary_calvus` | calvus horatius | ForceGreeting | works | the greeting opens | yes | reading |
| `mertascript` | merta | ForceGreeting | works | the greeting opens | yes | reading |
| `mirpalfollow` | sinnammu mirpal | ForceGreeting | works | the greeting opens | yes | reading |
| `nevrasa_dralor` | nevrasa dralor | ForceGreeting | works | the greeting opens | yes | reading |
| `ondresneranoscript` | ondres nerano | ForceGreeting | works | the greeting opens | yes | browser: s475 ON |
| `pemeniescript` | pemenie | ForceGreeting | works | the greeting opens | yes | reading |
| `plague_gedna` | lich_relvel | ForceGreeting | works | the greeting opens | yes | reading |
| `ragashscript` | ragash gra-shuzgub | ForceGreeting | works | the greeting opens | yes | reading |
| `raynascript` | rayna drolan | ForceGreeting | works | the greeting opens | yes | reading |
| `sadrifight` | golena sadri_a | ForceGreeting | works | the greeting opens | yes | reading |
| `sanvynscript` | sanvyn llethri | ForceGreeting | works | the greeting opens | yes | reading |
| `satyanascript` | satyana | ForceGreeting | works | the greeting opens | yes | browser: s1269 OFF |
| `scrollsales` | started script | ForceGreeting | works | the greeting opens | yes | reading |
| `skaalguardscript` | skaal_guard2 | ForceGreeting | works | the greeting opens | yes | browser: s723 OFF |
| `sleeperscript` | dralas gilu, dravasa andrethi, rararyn radarys and 11 more | ForceGreeting | works | the greeting opens | yes | reading |
| `spuriousscript` | gualtierus spurius | ForceGreeting | works | the greeting opens | yes | reading |
| `teris` | teris raledran | ForceGreeting | works | the greeting opens | yes | reading |
| `tulscript` | tul | ForceGreeting | works | the greeting opens | yes | reading |
| `ulfgarghostscript` | ulfgar_ghost | ForceGreeting | works | the greeting opens | yes | reading |
| `ulfgarscript` | ulfgar the unending | ForceGreeting | works | the greeting opens | yes | reading |
| `ulynefollow` | ulyne henim | ForceGreeting | works | the greeting opens | yes | reading |
| `vabdasghostscript` | ancestor_ghost_vabdas, ancestor_ghost_vabdas | ForceGreeting | works | the greeting opens | yes | reading |
| `viatrix_petilia` | viatrix petilia | ForceGreeting | works | the greeting opens | yes | reading |
