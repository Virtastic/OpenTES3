# Great House quest audit (2026-12-22)

Every quest of House Hlaalu (31), House Redoran (39) and House Telvanni (32): 102 quests, plus the three strongholds and
the house side of the Hortator votes. Ids and stage numbers only.

**This is an audit, not a played run.** Only the rows marked "played" were played, by the scenario named there.

## Result

| | Quests |
|---|---|
| Played from the first stage to the end by a two-player scenario that passed in its last logged run | 10 (4 of them also had a defect for a party or a friend) |
| Defect found in the audits of 2026-12-22 and fixed, the fix not played (findings 480, 482, 484, 620 to 626) | 21, with the 4 above |
| Checked by the rule tests and by reading, never played to the end | 72 |
| Nothing in the retail data can reach their stages | 3 |

## How deep this went

- **Rule tests, all 102:** `server/test/guildhouseplans.test.ts`, on the retail data. All pass.
- **Steps, all 102:** the generated list of steps was read once.
- **Dialogue:** the lines that calm, anger, move, show or hide another NPC, start a fight or a script, or hand something to
  an NPC, found by pattern and read. Ordinary lines were not read one by one.
- **Scripts:** every script that writes a house stage, and those of the escorts, guards, duels and strongholds.
- **Class table:** the verdicts assume `[sharing] scriptClasses = true`, the decided production setting. The live server
  ran without it on this date, and then a script's orders to an NPC are dropped (finding 184).
- **Not looked at:** how the quests look on screen, voices, and anything only a run shows.

## What the verdicts mean

- **played:** the scenario named played the quest to its end and passed in its last logged run (sweep of bada13b8).
  **played in part:** only the stages in the note. A stage a scenario only presets does not count.
- **test:** the rule tests hold, and the server mechanism behind them has its own tests. Not played.
- **walked:** a friend in a party went through it with a whole career on the real server, as a model of the client, not in a browser
  ([guilds.md](guilds.md#whole-careers-as-a-party-2026-12-23)).
- **read:** steps, lines, scripts or code were read and nothing was found. Not tested, not played.
- **fixed n:** finding n broke it. A failing test proved it, the fix is committed, no scenario has played it.
- **test (414):** an escort left waiting starts again after a logout or restart (finding 414 and its test).

**Party** is a member who did not do the step, whatever House they belong to, or none: standing with a House goes only to its
own members. **Strangers** is everything others may have done to the quest's people and things before you come. The rules
behind "test" (private and shared kills, quest items, escorts) are explained in [guilds.md](guilds.md).

## The quests

### House Hlaalu (31)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| hh_ashlanderebony (100, 200) | talk only | read | walked | test | read | the other end (200) needs the Zainab dead, by a script on their own people; its stages are the main quest audit's |
| hh_bankcourier (100) | talk only | read | walked | test | read |  |
| hh_bankfraud (100, 110) | 1 ordinary item | read | test, walked | test | read |  |
| hh_berosupport (100, 200) | 1 private kill | played: s1180 | test, walked | played: s1180 | read | arena duel with Garding, who yields under 70 health; the threshold is read from the player's own copy |
| hh_buriedtreasure (100, 110) | gold | read | test, walked | test | read |  |
| hh_capturespy (100, 110, 120) | 1 quest item | read | test, walked | test | read |  |
| hh_crassius (100) | talk only | read | walked | test | read | the end asks what the player wears; the player's own client answers |
| hh_destroyindarysmanor (100) | 1 shared kill | played: s1184 | fixed 624, walked | played: s1184 | read | **finding 624**: no target in a party with the owner of Indarys Manor, or led by any Redoran |
| hh_destroyteluvirith (100) | 1 shared kill | read | fixed 624, walked | test | read | **finding 624**, with the Telvanni owner of Tel Uvirith in the party. Only preset in s1180 |
| hh_disguisedarmor (100, 150, 200) | talk only | fixed 622 | walked | test | read | **finding 622**: Neminda's orders were never put on the guard in the other cell (10, 11) |
| hh_ebonydelivery (100, 110) | talk only | read | walked | test | read |  |
| hh_eggmine (100, 210) | 1 private kill | read | test, walked | test | read |  |
| hh_escortmerchant (100) | escort, own script | read | test, walked | test | test (414) |  |
| hh_guardmerchant (100, 200) | 1 shared kill | read; played in part: s212 | test, walked | test | read | s212 plays only Drarel Andus' attack, with the class table on |
| hh_indesp1 (100, 200) | 1 quest item | played: s488 | test, walked | played: s488 | read |  |
| hh_indesp2 (100, 110, 200) | talk only | read | walked | test | read |  |
| hh_indesp3 (100) | talk only | read | walked | test | read |  |
| hh_indesp4 (100, 110) | talk only | read | walked | test | read |  |
| hh_literacycampaign (100) | 2 ordinary items | read | test, walked | test | read |  |
| hh_nordsmugglers (100) | talk only | read | walked | test | read |  |
| hh_odirniran (100) | escort, 1 private kill, 1 shared kill | fixed 620 | fixed 620, walked | test | test (414) | **finding 620**: the Hlaalu side at Odirniran attacked its own ally on sight |
| hh_rentcollector (100, 110) | talk only | read | walked | test | read |  |
| hh_replacedocs (100) | 1 quest item, 1 ordinary item | read | test, walked | test | read | the chest's script runs on the player's client (finding 129) |
| hh_retaliation (100, 110, 120, 150, 200) | own script, 1 private kill | read | test, walked | test | read | starts by the script on the body of Ralen Hlaalo, on each player's client |
| hh_stronghold (300) | day counters, 1 shared kill, 2 quest items, own scripts | fixed 480, 622; played in part: s427 | test, walked | played in part: s635 | played in part: s427 | **480**: the queen's cure (140). **622**: Llaals Ores never got his place (150). s427: the day counter survives a night restart. Written, never run: s1441 |
| hh_sunkentreasure (100) | 1 quest item | read | test, walked | test | read |  |
| hh_theexterminator (100, 200) | talk only | read | walked | test | read | works by the kills; the cure path is dead in the retail game too |
| hh_twinlamps1 (100) | escort, own script | read | test, walked | fixed 623 | test (414) | **finding 623**: the slave hunters could attack another player's J'Saddha. The counter of freed slaves is each player's own |
| hh_twinlamps3 (100) | escort, own script | read | test, walked | fixed 623 | test (414) | **finding 623**: the same for the slave owners and Hides-His-Foot |
| hh_wincamonna (100, 110) | talk only | played: s1182, fixed 621 | fixed 621, walked | played: s1182 | read | both ends give two ranks at once. **Finding 621**: marked implausible, and a credited friend got one |
| hh_winsaryoni (100) | 1 quest item | played: s1182 | test, walked | played: s1182 | read | the robe was handed to the character, not fetched |

### House Redoran (39)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| hr_archmaster (100) | 1 private kill, arena | played: s1180 | test, walked | played: s1180 | read | the end is 70, by the arena script. The three quests before it were preset |
| hr_arobarkidnap (100) | escort, own script | read | test, walked | test | test (414) |  |
| hr_ashimanumine (100) | 1 shared kill | read | test, walked | test | read |  |
| hr_attackrethan (100) | 1 shared kill | read | fixed 624, walked | test | read | **finding 624**, with the Hlaalu owner of Rethan Manor in the party |
| hr_attackuvirith (100) | 1 shared kill | read | fixed 624, walked | test | read | **finding 624**, with the Telvanni owner of Tel Uvirith in the party |
| hr_billcollect (100) | 1 private kill, gold | fixed 482 | test, walked | fixed 625 | read | **482**: the gold on the body was lost. **625**: his two brothers turned on everybody (only with the class table on) |
| hr_calderacorrupt (100) | 1 quest item | read | test, walked | test | read | the slave who talks is one for the whole world; the quest needs the talk, not her following |
| hr_calderadisrupt (100) | 1 private kill, 1 quest item | read | test, walked | test | read | the same slave, killed: a private kill. Only preset in s1180 |
| hr_clearsarethi (100, 110) | 1 quest item | read | test, walked | test | read |  |
| hr_courier (100) | talk only | read | walked | test | read |  |
| hr_cowarddisgrace (100, 200) | 1 private kill, 1 ordinary item | read | test, walked | test | read | arena duel. Written, never run: s1443 |
| hr_cultelimination (100) | 1 shared kill | read | test, walked | test | read |  |
| hr_dagothtanis (100) | 1 shared kill | read | test, walked | test | read |  |
| hr_finddalobar (100, 200) | escort, own script | read | test, walked | test | test (414) |  |
| hr_findgiladren (100) | gold | read | test, walked | test | read |  |
| hr_findtharen (100, 110) | talk only | read | walked | test | read | his own script waits for the cure on the player's copy: covered by finding 480's fix, and by the potion line |
| hr_foundershelm (100, 200) | talk only | read | walked | test | read |  |
| hr_guardguarherds (100, 200) | 2 shared kills | read | test, walked | test | read |  |
| hr_guardmanor (none) | nothing | cut | cut | cut | cut | no line or script in the retail data writes it |
| hr_guardsarethi (100) | 2 shared kills | read | test, walked | fixed 626 | read | **finding 626**: if the assassins killed Athyn Sarethi he was dead for everybody for 72 game hours |
| hr_hlaanoslanders (100) | talk only | read | walked | test | read |  |
| hr_honorchallenge (100, 200) | 1 private kill | read; played in part: s475 | test, walked | played in part: s475 | read | s475 plays the duel (50 to 80) from a preset stage, with a watcher at the same stage |
| hr_kagouti (100) | 1 shared kill | read | test, walked | test | read |  |
| hr_koalcave (100) | escort, own script | read | test, walked | test | test (414) |  |
| hr_lostbanner (100) | 1 ordinary item | fixed 484 | test, walked | fixed 484 | read | **finding 484**: a last shield left on a body was gone for good |
| hr_madmilk (100, 110) | 1 private kill | read | test, walked | test | read | open question: after the first player calms the guards, they stay calm for everybody (the trade-off finding 056 chose) |
| hr_morvaynmanor (100) | 1 quest item | read | test, walked | test | read |  |
| hr_mudcrabnest (100, 200) | 1 shared kill | played: s486 | test, walked | played: s486 | read |  |
| hr_oldbluefin (100) | 1 shared kill | read | test, walked | test | read |  |
| hr_oldflame (100, 101, 110) | talk only | read | walked | test | read |  |
| hr_orethisisters (100) | nothing | cut | cut | cut | cut | no line or script in the retail data writes it |
| hr_ransommandas (100) | escort, own script | read | test, walked | test | test (414) |  |
| hr_redastomb (100, 110) | 3 quest items | read | test, walked | test | read |  |
| hr_rescuesarethi (100) | escort, own script | read | test, walked | test | test (414) |  |
| hr_shishireport (100, 110) | talk only | fixed 620 | fixed 620, walked | test | read | **finding 620**: the Redoran at Shishi attacked their own reinforcement. Written, never run: s1872 |
| hr_shurinbaal (100) | 2 shared kills | read | test, walked | test | read |  |
| hr_sixthhousebase (100) | 1 private kill, 1 quest item | read | test, walked | test | read |  |
| hr_stronghold (300) | day counters, 2 quest items, gold, own scripts | read; played in part: s1183 | test, walked | played in part: s1183 | read | s1183 plays 10 to 70. The later stages, the miners and the wives were read. Written, never run: s1703 |
| hr_taxcollector (100) | talk only | read | walked | test | read |  |

### House Telvanni (32)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| ht_archmagister (100) | 1 private kill | played: s1181, fixed 621 | fixed 621, walked | played: s1181 | read | **finding 621**: several ranks at once |
| ht_attackindarys (100) | 1 shared kill | played: s1184 | fixed 624, walked | played: s1184 | read | **finding 624** |
| ht_attackrethan (100) | 1 shared kill | read | fixed 624, walked | test | read | **finding 624**. Only preset in s1184 |
| ht_aurielbow (100) | 1 quest item | read | test, walked | test | read |  |
| ht_baladasally (100) | talk only | read | walked | test | read |  |
| ht_blackjinx (100) | talk only | read | walked | test | read |  |
| ht_chroniclesnchuleft (none) | 1 ordinary item | read | test, walked | test | read | an errand of ht_dwemerlaw: it has no end stage of its own |
| ht_cureblight (100) | talk only | read | walked | test | read |  |
| ht_daedraskin (100) | 1 ordinary item | read | test, walked | test | read |  |
| ht_dahrkmezalf (100) | 1 quest item | read | test, walked | test | read | the centurion that joins the player after the end changes cells by a script; read only |
| ht_drakepride (100) | 1 quest item | read | test, walked | test | read |  |
| ht_dwemerlaw (110, 120, 130) | 1 ordinary item, gold | read | test, walked | test | read |  |
| ht_eddieamulet (100) | own script, 1 ordinary item | read | test, walked | test | read |  |
| ht_eddiering (100) | own script, 1 ordinary item | read | test, walked | test | read |  |
| ht_fireandfaith (none) | 1 ordinary item | read | test, walked | test | read | an errand of ht_dwemerlaw: it has no end stage of its own |
| ht_fleshamulet (100) | 1 quest item | read | test, walked | test | read |  |
| ht_fyrmessage (100) | talk only | read | walked | test | read |  |
| ht_killneloth (100) | nothing | cut | cut | cut | cut | no line or script in the retail data writes it |
| ht_minecure (100) | own script | fixed 480 | test, walked | test | read | **finding 480**: the cure of the queen never counted, and Aryon's line stopped here. Written, never run: s1871 |
| ht_monopoly (100, 200) | talk only | read | walked | test | read |  |
| ht_muck (100) | 1 ordinary item | played: s487 | test, walked | played: s487 | read |  |
| ht_nchuleftkey (100) | 1 quest item | read | test, walked | test | read |  |
| ht_odirniran (100) | 1 shared kill | fixed 620 | fixed 620, walked | test | read | **finding 620**: the Telvanni side at Odirniran attacked its own ally on sight |
| ht_recruiteddie (100) | 1 ordinary item | read | test, walked | test | read |  |
| ht_shishi (100) | 1 shared kill | fixed 620 | fixed 620, walked | test | read | **finding 620**: the same for the Telvanni at Shishi |
| ht_silverdawn (100) | gold | read | test, walked | test | read |  |
| ht_slaverebellion (100, 110) | 1 private kill, 1 quest item | read | test, walked | test | read |  |
| ht_sloadsoap (100) | talk only | read | walked | test | read |  |
| ht_spybaladas (100) | talk only | read | walked | test | read |  |
| ht_stronghold (300) | day counters, 3 quest items, gold, own scripts | read | test, walked | test | read | soul gems, build stages and staff were read. Written, never run: s1440 |
| ht_theranaclothes (100) | talk only | read; played in part: s1340 | walked | fixed 623 | read | s1340 plays 70 and 72. **Finding 623**: Therana could attack another player's Ra'Zahr |
| ht_wizardspells (100) | talk only | read | walked | test | read |  |

## Strongholds

| Part | Solo | Friend or stranger beside you | Relog, restart |
|---|---|---|---|
| Contract and deed | played: s1183 (the contract was handed over) | played: s1183, the other player's gold and journal stay | read |
| Day counters of the three building stages | played: s1183 (the first) | played: s1183, only the builder's days count | played: s427 (Hlaalu) |
| Walls, houses and foreman shown per stage | played: s1183 (the first) | played: s635, two stages side by side | played: s635 |
| Staff and shops | read | read | read |
| Miners, wives, guards | read, fixed 622 | test: `careerdrops.test.ts`, every stage of the three lines, together, one behind, one late, an hour after a stranger | test: the same, a login over each step |
| The queen of the Hlaalu mine | fixed 480 | test | read |
| Telvanni soul gems and centurion book | read | test | read |
| Visiting a friend's stronghold | test | fixed 624; a later stage is written in s1703, never run | read |
| Three strangers of one House build at once in one place | - | test: `threebuilders.test.ts`, all three Houses, script classes on and off: each sees what they built, the visitor a bare hill, a friend the house of the leader | - |
| Each House sent against another's manor while its owner builds | - | test: `strangercareers.test.ts` ("Rivals: three Houses") | - |
| Your own stronghold while a friend leads the party | - | fixed 1285: it was gone, indoors and on the site. s2127 written, never run | - |

## The house side of the Hortator votes

The stages themselves (b5_, b6_, b7_) are in [main-tribunal-bloodmoon.md](main-tribunal-bloodmoon.md). Checked here: which
councilor a house quest can take away before the vote. A councilor killed by a player is dead for that player and their
party only. The one exception was Athyn Sarethi (finding 626, fixed). Every line that counts votes was read; the counts are
each character's own.

## Open questions

1. **hr_madmilk:** the guards calmed by the first player stay calm for everybody. Finding 056 chose this. Should they
   stand hostile again for the next Redoran?
2. **hr_guardsarethi:** if Athyn dies, he is dead for good for the quest's player and also for their party, as finding 054
   decided. The party loses his quests and his vote.

## What needs a run, in order of value

1. **s1871**: ht_minecure for two strangers, the cure of the queen (finding 480). It blocks the rest of Aryon's line. The
   Hlaalu queen (hh_stronghold 140) uses the same fix and has no scenario: s1441 kills her instead.
2. **s1872**: hr_shishireport with a stranger present (finding 620). hh_odirniran, ht_shishi and ht_odirniran use the same
   fix. A Redoran and a Telvanni in one party at Shishi have no scenario.
3. **The rival lords** with a member of the owner's House in the party (finding 624).
4. **hh_twinlamps1 and hh_twinlamps3**, two players escorting at once (finding 623).
5. **s1440, s1443 and s1703**, written earlier and never run.
6. **The other escorts:** hh_escortmerchant, hr_arobarkidnap, hr_finddalobar, hr_koalcave, hr_ransommandas, hr_rescuesarethi.
7. **The upper building stages** of all three strongholds.
