# Guild and vampire clan quest audit (2026-12-22)

Every quest of the Fighters Guild (32), Mages Guild (34), Thieves Guild (31), Morag Tong (49) and the vampire clans
(13): 159 quests, plus the 4 guild rank-ups and 3 readmissions the planner generates. Ids and stage numbers only. The
Great Houses are in [houses-handover.md](houses-handover.md); the Legion, Cult and Temple are in
[imperial-misc.md](imperial-misc.md).

## Result

| | Quests |
|---|---|
| A two-player scenario played the quest, or the part named in its row, and passed in its last logged run | 19, and 2 of the fixed ones |
| Defect found and fixed here, the fix not played (findings 481 and 482) | 4 |
| Checked by the rule tests and by reading, never played | 127 |
| Needs a run before it can be called working | 5 (all vampire clans) |
| Cut in the retail game, nothing can start it | 4 |
| Known defect still open | 0 (mt_db_carecalmo stage 50, OT3-1929, passed in the solo matrix on 1152f3dc) |

Finding 480 (cures), 483 (bodies that did not stand again) and 484 (last copies) came out of this audit too. 480 and 484
concern house quests; 483 concerns every shared kill below.

## How deep this went

- **Rule tests, all 159:** `server/test/guildhouseplans.test.ts` builds the plans, script classes, phase refs, kill
  targets and quest items from the retail data and checks nine rules on every plan. Run it with `OMW_MWDATA=<Data Files>`.
- **Steps, all 159:** the generated list of steps was read once.
- **Scripts:** every script that writes a stage of these quests, the writ scripts by their eleven shapes.
- **Dialogue:** read in full for the clans' quests named in the notes. For the guilds, only the lines that change
  something besides the player's own journal, pack and standing. Ordinary lines were not read one by one.
- **Class table:** the verdicts assume `[sharing] scriptClasses = true`, the decided production setting. The live server
  ran without it on this date. Then finding 184 applies: a script's orders to an NPC are dropped, so the bystanders of
  mt_writoran, mt_writguril and mt_writmavon are not calmed. The two clan duels were not checked in that mode.

## What the verdicts mean

- **played:** the scenarios named played the quest to its end, or the part in brackets, and passed in their last logged
  run. A quest that a scenario only presets does not count.
- **test:** the rule tests hold for this quest, and the server mechanism they rely on has its own tests. Not played.
- **walked:** a friend in a party went through it with a whole career on the real server, as a model of the client, not in a browser
  ([Whole careers as a party](#whole-careers-as-a-party-2026-12-23)).
- **read:** steps, scripts or code were read and nothing was found. Not tested, not played.
- **fixed n:** finding n broke it. A failing test proved it, the fix is committed, no scenario has played it.
- **test (414):** an escort left waiting starts again after a logout or restart (finding 414 and its test).

Columns: **party** is a member who did not do the step. **Strangers** is everything others may have done to the
quest's people and things before you come.

The rules behind "test", in words:

- **Private kill** (AI Fight under 80): the first blow gives the attacker's party its own fight and body. Nobody else
  sees it. Party members who shared the kill get the credit and their own loot.
- **Shared kill** (80 or more): everyone sees one fight. The killers keep it dead; for everyone else it stands again
  after 2 game hours, instead of 72.
- **Quest item:** every character finds their own copy, bound to them.
- **Escort:** each player gets their own copy of the follower.
- **Shown, hidden or moved by a quest:** for that character only.

## The quests

### Fighters Guild (32)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| fg_alofsfarm (100) | 1 shared kill | read | test, walked | test | read |  |
| fg_beneranbounty (100) | 1 shared kill | read | test, walked | test | read |  |
| fg_bigbosses (100, 110) | 1 private kill | played: s1121, fixed 482 | test, walked | test | read | **finding 482**: the Skeleton Key that Stacey's script puts on the body was lost |
| fg_corprusstalker (89, 90, 100) | 1 shared kill | read | test, walked | test | read | the stalker is hostile: a shared fight, stands again after 2 game hours, dead for its killers |
| fg_debtorc (100, 200) | talk only | read | walked | test | read |  |
| fg_debtstoine (100) | talk only | read | walked | test | read |  |
| fg_deseledebt (100) | talk only | read | walked | test | read |  |
| fg_dissaplamine (100, 110) | escort, own script | read | test, walked | test | test (414) | Teres Arothan follows as a copy; the stage is written by his script on the player's client |
| fg_duniraisupply (100, 110) | 1 private kill | read | test, walked | test | read |  |
| fg_egg_poachers (100) | 2 shared kills | read | test, walked | test | read |  |
| fg_elithpalsupply (100, 200) | talk only | read | walked | test | read | Written, never run: s1435 |
| fg_engaerbounty (100) | 1 private kill | read | test, walked | test | read |  |
| fg_findpudai (100) | 1 ordinary item | read | test, walked | test | read | 7 eggs asked for, 7 placed, each taken per character |
| fg_hungerloose (100) | 1 private kill | read | test, walked | test | read |  |
| fg_khajiitbounty (100) | 1 private kill | read | test, walked | test | read |  |
| fg_killbosses (100) | 3 private kills | played: s1120 | test, walked | test | read | the three victims give the Thieves Guild's jobs: private forks, so no Thief loses them |
| fg_killcronies (100) | 1 private kill | read | test, walked | test | read | Written, never run: s1435 |
| fg_killhardheart (100) | 1 private kill | played: s495 s1121 | test, walked | test | read |  |
| fg_nchurdamz (100, 110) | escort, own script | read | test, walked | test | test (414) | Larienna Macrina and Hrelvesuu are shown per character; she follows as a copy |
| fg_orcbounty (100) | 1 private kill | played: s1571 | test, walked | played: s1571 | read |  |
| fg_rathunt (105, 110) | 1 shared kill | played: s489 s436 | test, walked | test | read | first contract: gp-quests owns it. 3 rats asked for, 3 placed, each death per character |
| fg_sanit (100) | talk only | cut | cut | cut | cut | cut in the retail game: nothing writes it |
| fg_silencemagistrate (100) | 1 private kill | read | test, walked | test | read |  |
| fg_silencetaxgirl (100) | 1 private kill | read | test, walked | test | read |  |
| fg_sottilde (100) | talk only | read | walked | test | read |  |
| fg_suranbandits (100, 110) | 1 shared kill | read | test, walked | test | read |  |
| fg_telasero (100, 110) | escort, own script | read | test, walked | test | test (414) | Sondaale is shown and follows per character (phase ref). Written, never run: s1754 |
| fg_telvanni_agents (100) | 1 private kill, 3 shared kills | read | test, walked | test | read | 4 deaths wanted; three of the four are hostile: shared bodies, back after 2 game hours |
| fg_tenimbounty (100) | 1 shared kill | read | test, walked | test | read |  |
| fg_tonguetoad (100) | talk only | read | walked | test | read |  |
| fg_vas (100, 105) | 1 shared kill, escort, own script | read | test, walked | test | test (414) | Ulyne Henim is shown, follows, is hidden per character; Daris Adram is hostile: a shared body, back after 2 game hours. Written, never run: s1754 |
| fg_verethigang (100) | 1 shared kill | read | test, walked | test | read |  |

### Mages Guild (34)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| mg_advancement (100) | 1 ordinary item | read | test, walked | test | read | only offered at a rank the plan generator cannot express; its lines are conditioned on rank and gold alone. Read, no shared state |
| mg_apprentice (100, 200) | 1 shared kill | read | test, walked | test | read |  |
| mg_bcshrooms (100) | 4 ordinary items | played: s480 | test, walked | test | read | first contract: gp-quests owns it |
| mg_bethamez (100) | 1 ordinary item | read | test, walked | test | read |  |
| mg_bowl (100) | 1 ordinary item | read | test, walked | test | read |  |
| mg_dwarves (100) | 3 quest items | read | test, walked | test | read |  |
| mg_escortscholar1 (100) | escort, own script | read | test, walked | test | test (414) | Tenyeminwe is a phase ref: one copy for each escorting player; a wait outlives a logout (finding 414). Written, never run: s1430 |
| mg_escortscholar2 (100) | escort, own script | read | test, walked | test | test (414) | Itermerel is a phase ref; the quest also hides and shows them, for that character only. Written, never run: s1430 s1431 |
| mg_excavation (100, 110) | 1 quest item, own script | read | test, walked | test | read | stage 40 comes from a client-class script |
| mg_flowers (100) | 4 ordinary items | read | test, walked | test | read |  |
| mg_guildmaster (100) | 1 private kill, own script | played: s496 | test, walked | test | read | the arena fight: s496. Written, never run: s1597 |
| mg_joinus (100) | talk only | read | walked | test | read |  |
| mg_killnecro1 (100) | 1 shared kill | read | test, walked | test | read | Written, never run: s1431 |
| mg_killnecro2 (100) | talk only | read | walked | test | read | Written, never run: s1431 |
| mg_killtelvanni (100) | 5 private kills | read | test, walked | test | read | five councillors, two of them hostile story kills or forks; opens only after the main quest |
| mg_mzuleft (100) | 1 quest item | read | test, walked | test | read |  |
| mg_nchuleftbook (100) | 1 ordinary item | played: s1124 (the job only) | test, walked | test | read |  |
| mg_paydues (100) | talk only | read | walked | test | read |  |
| mg_potion (100) | talk only | read | walked | test | read | Written, never run: s1430 |
| mg_returnbook (100) | talk only | played: s1559 | walked | test | read | both endings per character (findings 129, 130) |
| mg_sabotage (100) | talk only | read | walked | test | read | gemInDesk is written by a client-class desk script; the desk is a phase ref, the fake gem a quest item |
| mg_science (100) | 1 ordinary item | read | test, walked | test | read |  |
| mg_sharn_necro (10) | 1 quest item | read | test, walked | test | read |  |
| mg_soulgem2 (100) | talk only | read | walked | test | read | the soul flag is a local of Skink written by client-class scripts. Written, never run: s1431 |
| mg_spycatch (100, 110) | talk only | read | walked | test | read | Tiram Gadar and Ranis Athrys are hidden for that character only |
| mg_staffmagnus (100) | 1 quest item | read | test, walked | test | read |  |
| mg_stealbook (100) | 1 quest item | read | test, walked | test | read | same chest and book as mg_returnbook |
| mg_stolenreport (100) | 2 quest items | played: s1122 | test, walked | test | read |  |
| mg_stopcompetition (100, 110) | 1 private kill | read | test, walked | test | read | Written, never run: s1430 |
| mg_telvanni (100) | talk only | cut | cut | cut | cut | cut in the retail game: nothing writes 10 or 100. mg_guildmaster does not need it |
| mg_vampirecure (100) | 1 ordinary item | read | test, walked | test | read | Written, never run: s1431 |
| mg_vampvol2 (100) | 1 ordinary item | read | test, walked | test | read |  |
| mg_warlocksring (100) | 1 quest item | read | test, walked | test | read |  |
| mg_wisewoman (100, 110) | 1 shared kill, escort | read | test, walked | test | test (414) | two escorts and one PositionCell, all on phase refs. Written, never run: s1431 |

### Thieves Guild (31)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| tg_aldruhndefenses (100) | 1 ordinary item | read | test, walked | test | read |  |
| tg_badgandosa (100) | 1 quest item | read | test, walked | test | read |  |
| tg_balmoradefenses (100, 110) | talk only | read | walked | test | read |  |
| tg_bitterbribe (100, 110, 120) | 1 quest item, own script | read | test, walked | test | read | the bitter cup's two choices come from a client-class script. Written, never run: s1435 |
| tg_brotherbragor (100, 110) | 1 ordinary item | read | test, walked | test | read |  |
| tg_brotherthief (100, 110) | 1 quest item | read | test, walked | test | read | the key is put on Stacey by their own line and handed over; a quest item |
| tg_cookbookalchemy (100, 110) | 1 ordinary item | read | test, walked | test | read |  |
| tg_dartsjudgement (100, 105) | 1 ordinary item | read | test, walked | test | read |  |
| tg_diamonds (100) | 1 ordinary item | played: s481 | test, walked | test | read | first contract: gp-quests owns it |
| tg_ebonystaff (100, 105, 110) | 1 quest item | read | test, walked | test | read |  |
| tg_enemyparley (100, 110) | talk only | read | walked | test | read |  |
| tg_grandmasterretort (100) | 1 ordinary item | read | test, walked | test | read |  |
| tg_hostage (100, 110) | talk only | read | walked | test | read |  |
| tg_killhardheart (100) | 1 private kill | played: s495 | test, walked | test | read |  |
| tg_killienith (100) | 1 shared kill, 1 scripted spawn | read, fixed 481 | test, walked | test | fixed 481 | **finding 481**: Ranes Ienith is placed once by a script and was lost for good after 15 minutes, a logout or a restart |
| tg_lootaldruhnmg (100) | 1 ordinary item | played: s1124 | test, walked | test | read | the job hides nine Mages Guild members: for the thief alone (all phase refs) |
| tg_manorkey (100) | 1 quest item | read | test, walked | test | read |  |
| tg_masterhelm (100) | 1 ordinary item | read | test, walked | test | read |  |
| tg_missionreport (100) | talk only | cut | cut | cut | cut | cut in the retail game: nothing writes it |
| tg_overduepayments (100) | 3 ordinary items | read | test, walked | test | read |  |
| tg_redorancookbook (100) | talk only | read | walked | test | read |  |
| tg_sadrithmoradefenses (100, 110) | 1 ordinary item | read | test, walked | test | read |  |
| tg_ss_churchpolice (100) | 1 ordinary item | read | test, walked | test | read | Written, never run: s1434 |
| tg_ss_enamor (100) | talk only | read | walked | test | read | enamorInChest is written on the player's client. Written, never run: s1433 |
| tg_ss_generosity1 (100, 110) | 1 quest item | read | test, walked | test | read | the amulet is handed over per character; Bolvyn Venim's fight is a private fork. Written, never run: s1432 |
| tg_ss_generosity2 (100) | 1 quest item | read | test, walked | test | read | Written, never run: s1433 |
| tg_ss_greedyslaver (100, 110, 120) | 2 ordinary items | played: s460 s810 | test, walked | test | read | both the sale and the kill branch are played. Written, never run: s1434 |
| tg_ss_plutocrats (100) | 4 quest items, 4 ordinary items | read | test, walked | test | read | Written, never run: s1434 |
| tg_ss_yngling (100, 110) | 1 private kill, 1 quest item | read | test, walked | test | read | Written, never run: s1432 s1433 |
| tg_vintagebrandy (100) | 1 ordinary item | read | test, walked | test | read |  |
| tg_withershins (100) | 1 ordinary item | read | test, walked | test | read |  |

### Morag Tong (49)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| mt_db_aldsotha (100) | 1 shared kill | read | test, walked | test | read | Written, never run: s1753 |
| mt_db_assernerairan (100) | 1 shared kill | read | test, walked | test | read | Written, never run: s1753 |
| mt_db_carecalmo (100) | talk only | read | walked | test | read | Stage 50 (talk him down) could not be reached (OT3-1929); mended by 620 and 1433, and the solo matrix reached it on 1152f3dc. The two-player s1753 is written, never run |
| mt_db_contact (100) | talk only | read | walked | test | read | dialogue only. Written, never run: s1422 s1753 |
| mt_db_darys (100, 110) | talk only | read | walked | test | read | dialogue, then Movis Darys' death or talk. Written, never run: s1753 |
| mt_grandmaster (100, 110) | talk only | played: s494, fixed 482 | walked | test | read | s494 plays both ends, the hand-over and the duel. **Finding 482**: after the duel the Sanguine items and the amulet that Eno Hlaalu's script puts on the body were lost |
| mt_s_balancedarmor (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_deepbiting (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_denial (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_fleetness (100) | 1 quest item | read | test, walked | test | read | opens the Sanguine series. Written, never run: s1753 |
| mt_s_fluidevasion (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_glibspeech (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_golden (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_green (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_hewing (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_hornyfist (100) | 1 quest item | played: s1163 | test, walked | test | read |  |
| mt_s_impaling (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_leaping (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_martialcraft (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_nimblearmor (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_red (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_safekeeping (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_silver (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_smiting (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_stalking (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_stolidarmor (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_sublime (100) | 1 quest item | read | test, walked | test | read | ends the middle of the series; mt_db_assernerairan waits for it. Written, never run: s1753 |
| mt_s_sureflight (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_swiftblade (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_transcendent (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_transfiguring (100) | 1 quest item | read | test, walked | test | read |  |
| mt_s_unseen (100) | 1 quest item | read | test, walked | test | read |  |
| mt_writbaladas (100, 110) | 1 private kill, own script | read | test, walked | test | read | raises TelvanniDead, each character's own; opens only after the main quest |
| mt_writbelvayn (100, 110) | 1 shared kill, own script | read | test, walked | test | read |  |
| mt_writbemis (100, 110) | 1 private kill, own script | read | test, walked | test | read |  |
| mt_writbero (100, 110) | 1 private kill, own script | read | test, walked | test | read | opens only after the main quest |
| mt_writbrilnosu (100, 110) | 1 private kill, own script | read | test, walked | test | read |  |
| mt_writgalasa (100, 110) | 1 private kill, own script | read | test, walked | test | read | Written, never run: s1605 |
| mt_writguril (100, 110) | 1 private kill, own script | played: s1163 | test, walked | test | read | three bystanders are calmed by the script; its body carries a Sanguine item |
| mt_writmavon (100, 110) | 1 private kill, own script | read | test, walked | test | read | six bystanders are calmed by the script |
| mt_writnavil (100, 110) | 1 shared kill, own script | read, fixed 481 | test, walked | test | fixed 481 | **finding 481**, as tg_killienith: stage 100 needs both brothers, 75/85 need one. Written, never run: s1752 |
| mt_writneloth (100) | talk only | cut | cut | cut | cut | cut in the retail game: nothing writes it |
| mt_writoran (100) | 1 private kill, own script | played: s485 | test, walked | test | read | first contract: gp-quests owns it. 6 bystanders in the house are calmed by the script on the writ holder's client; the target himself is a private fork |
| mt_writsadus (100, 110) | 1 shared kill, own script | played: s1162 (the job only) | test, walked | test | read |  |
| mt_writsaren (100, 110) | 1 private kill, own script | played: s1162 | played: s1162, walked | test | read | Written, never run: s1421 |
| mt_writtherana (100, 110) | 1 private kill, own script | read | test, walked | test | read | as mt_writbaladas |
| mt_writvarro (100, 110) | 1 private kill, own script | read | test, walked | test | read | opens only after the main quest |
| mt_writvendu (100, 110) | 1 private kill, own script | read | test, walked | test | read | a pair: 75/85 after one, 80/90 after both; both private forks |
| mt_writyasalmibaal (100, 110) | 1 shared kill, own script | played: s430 (the kill) | test, walked | test | read |  |

### Vampire clans (13)

| Quest (its ends) | What it leans on | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|---|
| va_rimintil (100) | 1 private kill | read | test | test | read | private fork |
| va_shashev (100) | 1 private kill, 1 quest item | read | test | test | read | private fork; the key is a quest item |
| va_vampamulet (25, 30, 40, 50) | own script | needs a run | needs a run | needs a run | read | the line ends at 40 (the same count of twelve); 50 is the cattle penalty, as va_vamphunter 110 |
| va_vampblood (40, 50) | 1 quest item | read | test | test | read | one potion, two buyers (va_vampblood2): each character finds one, so either quest but not both, as in the retail game |
| va_vampblood2 (100) | 1 quest item | read | test | test | read | see va_vampblood |
| va_vampchild (40, 120, 130) | 1 shared kill, 1 ordinary item | read | test | test | read | the ring and the potion are handed over in dialogue; Kjeld is hostile: shared fight, stands again after 2 game hours |
| va_vampcountess (30, 50, 60, 70) | 1 shared kill, own script | needs a run | needs a run | needs a run | read | the line ends at 60 (the same count of twelve); 70 is the cattle penalty, as va_vamphunter 110. Merta is hostile: shared fight, stands again after 2 game hours |
| va_vampcult (30, 90, 120, 130) | 1 private kill, own script | read | test | test | read | Irarak is a private fork; the talk before the kill is the character's own |
| va_vampcurse (50, 100) | talk only | needs a run | needs a run | needs a run | needs a run | Mastrius' duel: his stat orders reach the talker's own copy and never the shared Mastrius (new test in phasefork.test.ts, class table on). 100 is written by nothing in retail; the quest ends at 90. Written, never run: s1755 |
| va_vampdust (100) | 1 ordinary item | read | test | test | read | 3 of an ordinary item with 9 loose copies and merchants |
| va_vamphunter (30, 80, 90, 100, 110) | 1 private kill, own script | needs a run | needs a run | needs a run | read | the line ends at 100 (twelve rival vampires dead, VampKills, counted per character: finding 036); 110 is only the penalty for killing one of the clan's cattle, by the dead one's own OnDeath script. The cattle are levelled spawns. The server gives the death to the killer alone (ondeathcredit.test.ts); whether the killer's client then runs the script needs s1751 (written, never run) |
| va_vampmarara (40, 100) | talk only | read | read | test | read | Marara is hostile and speaks: a phase ref and a story kill, back after 2 game hours |
| va_vamprich (80, 90) | own script | needs a run | needs a run | needs a run | needs a run | stage 65 needs Sanvyn Llethri's own script to see the fight begin and end: GetTarget is mirrored (OT3-356). Written, never run: s1755 |

### Rank-ups and readmissions (8)

| Plan | Solo | Party | Strangers | Relog, restart | Notes |
|---|---|---|---|---|---|
| rank: fighters guild | played: s1123 | played: s1123 | test | test | the rank is each character's own; the member beside is refused by the same NPC |
| rank: mages guild | played: s1123 | played: s1123 | test | test | as above; dues start at rank 3 and were not played (mg_advancement) |
| rank: thieves guild | played: s1123 | played: s1123 | test | test | as above |
| rank: morag tong | read | read | test | test | the same line and check with another faction |
| readmit: thieves guild | played: s1123 | played: s1123 | test | test | the fine and the count of expulsions are the character's own |
| readmit: fighters guild | read | read | test | test | same mechanism, no scenario |
| readmit: morag tong | read | read | test | test | same mechanism, no scenario |
| readmit: mages guild | fixed 1280, 1281 | read | read | test | no line of dialogue: a script on a ring in each hall counts the days between visits. Written, never run: s2126 |

"Test" here is `server/test/guildcareer.test.ts`: the server's record over a whole career (join, every rank, expulsion,
pardon, last rank) in 18 factions, a friend beside the player in the same, a rival or no faction, with a dropped connection, a
simulator restart and a server restart. It sends what a client reports; the dialogue itself is not in it.

### Two friends and the same place at the top, supplies, guides and beds

| | Verdict | Evidence |
|---|---|---|
| Both become head by the same quest in the same second | each gets the place once: the friend's step adds no rank when your own line wrote it, and never past the last | Lua runner and `factioncheck.test.ts` (1282) |
| Both challenge or murder the old head (Eno Hlaalu, Sjoring, Trebonius, Varus, Bolvyn) | in a party: both, if both struck or chose it; a friend who stood by keeps them (fixed 1284). Strangers each fight their own | `talkfight1284.test.ts`, `questaudit-sides.test.ts` |
| Two vampires of one party in rival clans | the war of one does not take the other's clan head; a rank-and-file vampire counts for both friends of one clan | `questaudit-sides.test.ts` |
| Ranks given beside a quest line (43 lines, every faction) | the credited friend gets them if a member in good standing; an expulsion is never handed on | read; `questcredit.test.ts` |
| Monthly supplies: the Fighters' and Mages' chests (8) | each character's own, full again after 30 of their own days | the tables mark all 8 as refilling; `organic-refill.test.ts`, `organic-roll.test.ts` |
| Guild guides | anybody is served, each pays their own fare | read; s1243, s1336 written, never run |
| Guild beds (124, owned by 11 factions) | the player's own engine asks the player's own rank; the server has no part in it | read |

## Whole careers as a party (2026-12-23)

`server/test/careerlines.test.ts` plays each line from its first quest to its last on the real server, in an order the givers allow, with modelled
clients (`server/bots/questmodel.ts`) and the retail tables, script classes on. **No browser, no walk, no fight.** Nobody is handed a stage of a quest
of the line they play; what the plans take for granted and nobody had earned is printed with the stage the player stood at. Every player's journal is
looked at after each quest, and whoever is behind plays the quest again alone. A stop is a quest somebody can no longer finish.

| Line | Quests | Alone | Two from the first quest | The friend joins after a third | Three, one drops out and comes back | Three, the leader leaves for good |
|---|---|---|---|---|---|---|
| Fighters Guild | 31 | 0 stops | 0 | 0 | 0 | 0 |
| Mages Guild | 33 | 0 | 0 | 0 | 0 | 0 |
| Thieves Guild | 30 | 0 | 0 | 0 | 0 | 0, also inside a quest at 8 places |
| Morag Tong | 48 | 0 | 0 | 0 | 0 | 0 |
| Imperial Legion | 20 | 0 | 0 | 0 | 0 | 0 |
| Tribunal Temple | 31 | 0 | 0 | 0 | 0 | 0 |
| Imperial Cult | 69 | 0 | 0 | 0 | 1: IC27_Oracle, as in the original | 0 |
| House Hlaalu | 31 | 0 | 0 | 0 | 0 | 0, also inside a quest at 8 places |
| House Redoran | 37 | 0 | 0 | 0 | 0 | 0, also inside a quest at 8 places |
| House Telvanni | 31 | 0 | 0 | 0 | 0 | 0, also inside a quest at 8 places |

- **Who joins late or drops out plays nearly the whole line again alone,** also quests they stood beside: the first line of a quest is each player's own, a
  friend who has not begun is not credited with the later ones, and whoever lacks one quest is not offered the next. All of it could still be finished.
  Joined after a third / dropped out (times away), quests done again: Fighters 28 / 28 (18) of 31, Mages 33 / 32 (18) of 33, Thieves 30 / 30 (17) of 30,
  Legion 18 / 16 (12) of 20, Temple 30 / 30 (14) of 31, Hlaalu 31 / 30 (23) of 31, Redoran 37 / 35 (26) of 37, Telvanni 31 / 31 (20) of 31,
  Morag Tong 48 / 46 (17) of 48, Imperial Cult 67 / 54 (24) of 69.
- **IC27_Oracle:** who was away when Lalatia sent the leader, and stood beside them again at Adusamsi, is sent straight on to the next errand and misses
  her thanks (OT3-3430). The original does the same to whoever serves Adusamsi before being sent. With `[rules] partyHoldSteps` (off by default) they play it in full.
- **State:** `c6bf5f14c` and once more on `29bb23b7b` (Telvanni after dropping out: 30, not 31); the Cult and the Tong with the friend seen on `4fbdadb01`; "inside a quest" on `9fc409d54`. Alone (but for the Cult) on the state
  of the same afternoon, before findings 2300 and 2301.
- **The Tong's writs:** all four ways with the friend seen; with the leader seen and with nobody seen together and dropping out. Before those two findings
  also a late friend with the leader seen, and the leader gone with nobody seen. Not played: a late friend with nobody seen.
- **HT_FireAndFaith** is the one quest a friend has to do again after a whole line together: its first stage is its last, and a first stage is nobody's but
  the writer's.
- **Not walked:** the other end of a quest with two, what the retail game cuts, and quests that shut each other out (one of the two was played).
- **Command:** `CAREER_LINES=fighters CAREER_HOW=drops ../ci/capped.sh 4 -- node --import tsx --test test/careerlines.test.ts`; `CAREER_WITNESS=lead|mate`
  has that one seen at every writ.

## Ten strangers on every career, script classes on (2026-12-23)

`server/test/strangercareers.test.ts` puts ten strangers at 49 places of the guild, House, Legion, Cult, Temple, Morag Tong, Hortator and clan
lines, each at another step, after an eleventh player on no quest has killed the steward, everybody else the errands speak to and every target. It needs the
retail files and is a model of the client (`server/bots/questmodel.ts`): no fight, no walk, no picture. **Nobody's step was blocked.** The
longest wait for somebody to stand again was 2 game hours. Parts of nine quests do not play alone in the
model either and were not judged: TG_SS_GreedySlaver, TG_SS_ChurchPolice, TG_SS_Generosity1 and 2, HH_DisguisedArmor, HH_Retaliation 15,
HR_Archmaster, HT_TheranaClothes 70 and B7_GothrenHort 50.

| Among strangers | Verdict | Evidence |
|---|---|---|
| Ten of different ranks speak to one steward at once | all ten are answered; a rank, an expulsion, the way back and a new head are each player's own | `stewardcrowd.test.ts` |
| One of them steals under the steward's eyes | the steward fights the thief and still serves the other nine | the same |
| One strikes back at a steward who attacked them | it was an assault, a murder, and out of the guild: fixed 1615, not played | the same, Lua runner |
| The summon or hireling of one strikes back | the steward lay dead for everybody: fixed 1616, not played | Lua runner, `friendlymatrix.test.ts` |
| One kills the steward for the place | dead for that player only | `stewardcrowd.test.ts` |
| Fighters Guild against Thieves Guild in one room; writs on Baladas, Dram Bero and Therana beside players who need them | nobody's target or talk is lost | `strangercareers.test.ts` ("Rivals") |
| Prices, training, fares, fines, purse | worked out on the player's own page from their own standing; purse and bounty are kept per character | read; `merchant-gold`, `personaldisposition564`, `finepaidtwice560`, `deadfine1440` tests |
| Somebody no quest names is killed by the world (a creature led into town, a fall) | dead for everybody up to 72 game hours | read; a question for the maintainer |

## The three clans and the cure, played by two (2026-12-22)

`server/test/careerdrops.test.ts` plays every quest plan of these lines in wired tests for two players: together, with one gone over each
step (a new login each time), with one who comes along late, and alone an hour of the game after a stranger did it. It is a model of the
client (`server/bots/questmodel.ts`): no fight, no walk, no picture.
All 13 clan quests and the cure (MS_VampireCure, MG_VampireCure) pass, after two fixes: **1286** (a friend who only watched Ano Vando or
Merta die before their own quest began lost them) and **1287** (credit put a friend at VA_VampChild 70 or VA_VampCurse 20, where the
speaker sends every vampire away). Scenario s2128 has both for two players, written, never run. Not covered by the model: the count of
twelve rival vampires and the two duels, whose scenarios are below.

## What needs a run, in order of value

1. **The end of the three clan lines** (s1751 plays the Aundae one for two vampires): va_vamphunter 100, va_vampcountess 60
   and va_vampamulet 40 need twelve rival vampires counted by each dead vampire's own script, on the killer's client. The
   same scenario kills one of the cattle (110), the only guild or clan stage written by the death of a levelled spawn. If
   that script does not run, the character only keeps a right they should have lost; the lines still end.
2. **mt_writnavil and tg_killienith** (s1752) with a logout between the two brothers (finding 481).
3. **The Dark Brotherhood line** (s1753), seven quests that must follow one another.
4. **The two clan duels** (va_vampcurse 90, va_vamprich 65), with the class table on: s1755, both for two vampires.
5. **The Fighters' escorts:** fg_telasero and fg_vas (s1754). fg_nchurdamz and fg_dissaplamine have no scenario.
6. **s1430 to s1435**, written earlier for the Mages and Thieves middles and never run.
