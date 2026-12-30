# Full-game coverage: what proves each quest line and system for two players

Date: 2026-12-01. Head: OpenTES3 `e0621fc6`, plus this branch's commits (the `fullgame` preset and
s494 to s496). Ticket: OT3-1030. Module: "Full-game audit 2026-11-12: Morrowind as an MMO".

`docs/AUDIT-PHASE1-COVERAGE.md` covers the audit's Phase 1: the main quest and each faction's
first contract. This map covers the whole game. For every main-quest stage group, every faction's
whole line, both expansions, the main side quests and every system, it names what proves it for two
players and that proof's last result. Where nothing proves it, it names the gap and the domain that
owns it.

## Headline

| Area | rows | proven for two players by a hand-written scenario | the quest matrix's pair run only | not covered |
|---|---|---|---|---|
| Main quest stage groups | 12 | 10 | 2 | 0 |
| Factions, whole lines | 14 | 0 | 1 (the Fighters Guild) | 13 |
| Tribunal beats | 15 | 10 | 0 | 5 |
| Bloodmoon beats | 12 | 8 | 0 | 4 |
| Main side quests | 11 | 6 | 0 | 5 |
| Systems | 17 | 14 | 0 | 3 |
| **All** | **81** | **48** | **3** | **30** |

**2026-12-22 (OT3-1895):** each of the 5 Tribunal and 4 Bloodmoon beats counted "not covered" above now has at least one
written two-player scenario (new: s1741 to s1748). **None of those beats has a passing run** (most never ran; s1569 failed
on 12-05 and was corrected since; s1221 passed, for its part of the Skaal side quests only), so the counts stand. The
per-plan audit of the `main`, `tribunal` and `bloodmoon` presets is `docs/quest-audit/main-tribunal-bloodmoon.md`.

How the rows are counted:
- A **whole faction line** counts as covered only when its first step, its middle and its end are
  each proven for two players. No faction line meets that yet:
  - All 14 first steps are proven.
  - Line ends:
    - 5 passed in the sweep of `bada13b8` (corrected 2026-12-22): Morag Tong (s494), Fighters and
      Thieves (s495), Legion and Mages (s496).
    - 3 are covered by their own beats: the Blades (the main quest), the Ashlanders (s490's
      naming) and the Skaal (s722, s723, s729).
    - 3 passed in the sweep of `bada13b8` (corrected 2026-12-22): Redoran (s1180), Telvanni (s1181) and Hlaalu (s1182).
    - 3 had nothing when this was written: the Imperial Cult, the East Empire Company and the Temple.
  - The middles exist mostly as matrix plans. Seven guild scenarios have since played single middle
    quests (s1120 to s1122, s1124, s1162, s1163, s1559); `quest-audit/guilds.md` says which. Only the Fighters Guild's middle has run in pair, so
    the Fighters Guild is the one line counted as matrix-only.
- **The quest matrix only** means the s710 pair run played the dialogue path with B, the second
  character, one stage behind A. Each step had seams (hooks for items, kills and travel) and had
  "leaks 0": no step of one character moved the other's journal or gold.

The last results are:
- **Sweep 88b3e8a1** (in progress, 329 of 367 scenarios run): 1 FAIL, s1030 (OT3-1022, the item
  duplication; fix `bc7019a8` held). 3 FLAKY: s198 (OT3-1026, fixed by `42355eb8`), s492
  (OT3-1027) and s724 (OT3-1028). Every other scenario cited below passed in it, or in 0ed264dd
  where 88b3e8a1 has not reached it yet.
- **Sweep 0ed264dd** (complete, 344 passed): s994 FAIL (a visual check, not gameplay). 6 FLAKY:
  s171, s340, s434, s59, s991 and s992.
- **Matrix pair f8a771dc** (2026-11-23, 129 plans, the last pair run): A blocked 2, B blocked 15,
  leaks 0. Every block had a runner cause (OT3-933 to OT3-936), and each was fixed afterwards. No
  pair run has measured those fixes, and the matrix has never run Tribunal, Bloodmoon, or any
  faction past its first contract except the Fighters Guild.
  (All 772 plans have since been run for two on a model without browsers, which is no play: see "Two players, all 772 plans" below.)
- **Never run** when this was written: s494, s495 and s496 (all three passed since). s996 (the main-quest party playtest).

Sources:
- `~/opentes3-work/logs/sweep-88b3e8a1.out` (in progress) and `sweep-0ed264dd.out`.
- `qm-pair-f8a771dc.out` (the last full pair run), and `qm-solo-8fcd3763.out` and
  `qm-solo-64a381c7.out` (the last solo runs, partial: 63 and 68 rows, all seams, 1 orphan).
- The scenario headers, `wasm-build/mp-scenarios/JOURNEY.md` and `QUESTBOT.md`.
- The plans from `server/tools/quest-plans.mjs` on the retail masters (772).

In the tables:
- **PASS**, **FLAKY** and **FAIL** are from 88b3e8a1, or from 0ed264dd when marked `(0ed2)`.
- **never** means the scenario has not run.
- **matrix: n plans** is how many generated plans hold the line. Only the main slice and the
  Fighters Guild line have run in pair.
- Every hand-written scenario uses some seams: the walk between towns, items handed over with
  `give:`, some kills with `hitn:`, and earlier stages with `quest:`, each one logged. The
  dialogue clicks, the result scripts, the server's records and the relogs are real. A
  **FINDING** is a product answer that a scenario collects and fails on at the end.

## Main quest

| Stage group | Two-player proof | Last result | Matrix (pair f8a771dc, A / B) |
|---|---|---|---|
| Arrival, chargen, the census office | s590 (two new players on the game's scripts), s405 (two chargens at once), s821, s183 | PASS, PASS, PASS, PASS | not in the matrix |
| Caius: the package, the Blades | s444 (real clicks, two stages); s996 (party playtest) | PASS; never | a1_1 seams / seams |
| Caius's first errand (A1_2) | s493 (A1_2 to 20 by real dialogue, each apart) | PASS (first run) | seams / seams |
| Caius's later errands A1_3 to A1_11, A1_V | **matrix only** | n/a | 9 rows seams / seams; a1_6 B blocked@5 (OT3-934, fixed since) |
| The Sleepers, A1_Dreams, A1_SleepersAwake | **matrix only** | n/a | 17 rows A seams; a1_sleepers_neldris B blocked@1 (OT3-933, fixed since) |
| Dagoth Gares (A2_2) | s594, s445, s835 | PASS, PASS, PASS | seams / seams |
| The prophecies (A2_1, A2_3, A2_4, A2_6) | s492 | FLAKY (OT3-1027) | 18 rows A seams; B blocked 2 (OT3-933, OT3-935, fixed since) |
| Hortator and Nerevarine (B1 to B8) | s490; s437 and s406 (party gaps) | PASS, PASS, PASS | 48 rows; b6_omanihort A blocked@50 (OT3-909), b3_zainabbride B blocked@20 (OT3-933) |
| Wraithguard, front path (B8_MeetVivec) | s491 | PASS | seams / seams |
| Wraithguard, back path (CX_BackPath) | s660, s933 | PASS, PASS | not in the f8a771dc filter (phase1 holds it) |
| Sixth House citadels (C2_Sunder, Vemyn, ash vampires) | s849, s964 | PASS, PASS | not in the f8a771dc filter |
| Red Mountain and EndGame (C3) | s446, s963, s860, s965, s429 | PASS, PASS (0ed2), PASS, PASS (0ed2), PASS | c3 seams / seams |

The main quest is proven to the end for two players. Two groups are matrix-only, by choice. They
are dialogue-and-item errands of the same shape as s493 (AUDIT-PHASE1-COVERAGE). Owner of any new
main-quest scenario: **main quest (s1100-1119)**.

## Factions, whole lines

Each faction has three columns: the first contract (Phase 1), the middle of the line (the matrix
plans), and the line's end (the top rank or the head's quest).

The **first step** column was refreshed on 2026-12-22 from the runs of 2026-12-04, the last ones to
play these scenarios (docs/AUDIT-PHASE1-COVERAGE.md names each head). The other columns date from
2026-12-01.

| Faction | First step | Middle (matrix) | Line end | Gap → owner |
|---|---|---|---|---|
| Fighters Guild | s489, s436, s770 stash, s841 chat (PASS 12-04) | fg_: 32 plans, **pair run** f8a771dc: 21 seams/seams, 10 B blocked (OT3-933/936, fixed since), 1 orphan (fg_sanit, cut content) | **s495** FG_KillHardHeart, s1121 the road through Stacey (PASS, PASS) | s1120 KillBosses, s1571 a bounty (PASS, PASS); s1754 two escorts written, never run; the other escorts and the rest of the middle, per quest in `quest-audit/guilds.md` → Mages, Fighters, Thieves (s1120-1139) |
| Mages Guild | s480 (PASS 12-04); s996 (PASS 11-30) | mg_: 34 plans, never run | **s496** MG_Guildmaster, the Trebonius arena duel (PASS) | s1122 reports, s1559 the returned book (PASS, PASS); s1430, s1431 written, never run; the rest of the middle: the guild's own quests (escorts, the necromancer kills, MG_VampireCure) → s1120-1139 |
| Thieves Guild | s481, s460, s810 (PASS 12-04) | tg_: 31 plans, never run | **s495** TG_KillHardHeart (PASS) | s1124 the raid (PASS); s1432 to s1435 written, never run; the rest of the middle: the Bal Molagmer TG_SS_* side line (s460/s810 cover GreedySlaver only) → s1120-1139 |
| Imperial Legion | s482 (PASS 12-04) | il_: 22 plans, never run | **s496** IL_Grandmaster, the Varus arena duel (never) | middle (the rescues, IL_KnightShield, IL_Courtesy) → Legion, Cult, EEC, Blades (s1140-1159) |
| Imperial Cult | s483, s977 (PASS 12-04) | ic*_: 96 plans (alms, tokens, the oracle line), never run | **none** (IC29_Crusher, the top of the line) | middle and end → s1140-1159 |
| East Empire Company (Morrowind, eb_) | s1147 EB_Express (PASS 12-04) | eb_: 12 plans, never run | none | the whole line (Canctunian Ponius's errands) → s1140-1159 |
| East Empire Company (Bloodmoon, co_) | s987, s1142 CO_1 (PASS 12-04) | co_: 22 plans, never run; s462 Raven Rock ColonyState per character (PASS) | **none** (CO_13 / CO_Estate, the Factor's end) | middle and end → s1140-1159 |
| Blades | s444 join, s493 A1_2 (PASS 12-04) | blades_: 14 trainer plans, never run | the Blades line is the main quest's (above) | the 14 trainer quests → s1140-1159 |
| Tribunal Temple | s484 (PASS 12-04) | tt_: 31 plans (the pilgrimages, the shrines), never run | **none** (Patriarch: TT_Hassour and the Temple's top) | middle (the pilgrimage shrines are activator scripts) and end → Temple, Morag Tong, Ashlanders (s1160-1179) |
| Morag Tong | s485, s430 a writ kill with a bystander, s1162 the writ in a party (PASS 12-04) | mt_: 49 plans (writs, Sanguine items), never run | **s494** MT_Grandmaster, both branches (PASS) | s1162, s1163 two writs and one Sanguine item (PASS, PASS); s1753 the Dark Brotherhood line and s1752 the Ienith brothers written, never run; the rest of the middle → s1160-1179; **not played, only read:** MT_WritNavil for a friend who stood beside Navil's death without the writ, left before his death script ran, and took the writ only afterwards. That the server has the death played again on their page (finding 1430) is tested on the server (`deathscene1430.test.ts`, by a door and by a closed page); that Ranes then comes and the quest goes on is read from BILL_MT_WritNavil. s2167 plays 1430 with the writ taken before (65b8c54f, script classes on): page reloaded at once, the server played the death once and the writ was done, and going in and out again changed nothing; out by the door, the stage was there on the return without the server's part. The friend who had no writ is not in it |
| Ashlanders (Urshilaku, Ahemmusa, Zainab, Erabenimsun) | s492, s490 (PASS 12-04) | b1-b4 lines in the main slice, pair run (b3_zainabbride B blocked@20, fixed since); b2a/b2b/b2c never in the pair filter | the Nerevarine naming (s490) | the Ahemmusa/Zainab/Erabenimsun side lines for two players → s1160-1179 |
| House Hlaalu | s457, s488, s635 strongholds per character (PASS 12-04) | hh_: 31 plans, never run | **s1182** HH_WinSaryoni and HH_WinCamonna, both ends (PASS) | s1180 HH_BeroSupport, s1184 HH_DestroyIndarysManor (PASS, PASS); s1441 written, never run; the rest of the middle: audit only, **never played** ([houses.md](quest-audit/houses.md)) |
| House Redoran | s486; s490 Hortator (PASS 12-04) | hr_: 39 plans, never run | **s1180** HR_Archmaster, the arena duel (PASS) | s475 HR_HonorChallenge's duel, s1183 the first building stage (PASS, PASS); s1443, s1703 written, never run; the rest: audit only, **never played** ([houses.md](quest-audit/houses.md)) |
| House Telvanni | s487; s490 (PASS 12-04) | ht_: 32 plans, never run | **s1181** HT_Archmagister (PASS) | s1184 HT_AttackIndarys, s1340 part of HT_TheranaClothes (PASS, PASS); s1440 written, never run; the rest: audit only, **never played** ([houses.md](quest-audit/houses.md)) |
| Skaal (Bloodmoon) | s721, s722 (PASS 12-04) | bm_ Skaal plans in the bloodmoon slice, never run | s723 siege, s729 the six stones (PASS, PASS (0ed2)) | see Bloodmoon |
| Rank-ups (7) and readmissions (7) | s1123: Fighters, Mages, Thieves rank-ups and the Thieves' readmission (PASS) | 14 plans in the guilds slice, never run | n/a | → s1120-1139 for the guilds, s1160-1199 for the Temple, Tong and Telvanni |

### The line ends written on this branch (domain owners, please note)

| id | lines | owner domain | what only a run can tell |
|---|---|---|---|
| s494-morag-tong-grandmaster | Morag Tong end (MT_Grandmaster: A lets Eno Hlaalu retire, B slays him) | Temple, Morag Tong, Ashlanders (s1160-1179) | whether enoHlaaluScript's Disable is A's alone; whether Eno's OnDeath PCRaiseRank reaches B |
| s495-hard-heart-two-guilds | Fighters and Thieves ends on one target (FG_ and TG_KillHardHeart) | Mages, Fighters, Thieves (s1120-1139) | whether A's kill of Sjoring stays out of B's world and Stacey does not pay B for it |
| s496-arena-duels-two-lines | Legion end (Varus) and Mages end (Trebonius) in one Arena Pit | Legion (s1140-1159) and Mages (s1120-1139); the arena machinery also serves Redoran's and Hlaalu's ends (s1180-1199) and B5_VenimHort | whether vivecArenaScript brings each character's opponent and the DuelActive global is per character |

Each has a plan test (`server/test/s49{4,5,6}plan.test.ts`) that pins its INFO ids, scripts,
door refs and the planner's matching steps on the retail masters.

## Tribunal

| Beat | Two-player proof | Last result | Gap → owner |
|---|---|---|---|
| The trip to Mournhold (Asciene Rane) | s455 | PASS | |
| Dark Brotherhood attack on sleep (TR_DBAttack) | s458, s453 | PASS, PASS | |
| The DB hideout and Dandras (TR_DBHunt) | s712 | PASS | |
| Mournhold's rules per player (no levitation, Sotha Sil) | s700 | PASS | |
| The goblin warchiefs (TR_KillGoblins) | s713 | PASS | |
| Helseth's champion, Karrod (TR_Champion) | s714, s760 (a bystander at 70) | PASS, PASS (0ed2) | |
| The Shrine of the Dead escort (TR_ShrineDead) | s715 | PASS | |
| The Mazed Band (TR_MazedBand) | s716 | PASS | |
| The weather machine (TR_ShowPower) | s717 | PASS | |
| Sotha Sil and Almalexia (TR_SothaSil) | s718, s719 (the ash storm after) | PASS, PASS | |
| Bamz-Amschend (TR_Bamz) | **s1741** (both orders of the report) | never | a run |
| Helseth's plot, Barenziah (TR_Assassins) | **s1741** (10 to 80), **s1742** (the night ambush, 80 to 100) | never | a run |
| The Plaza Brindisi Dorom attack (TR_MHAttack) | **s1569** (10 to 30, two friends without a party) | FAIL (12-05; the scenario was wrong, finding 163; corrected, not run since) | a run |
| Trueflame (TR_Blade) | **s1450** | never | a run |
| Mournhold side quests (ms_* of Tribunal: Crimson Plague, the museum, the Battlebots, Black Dart; TR05 to TR09; Calvus) | s661 (MS_Adulterer's ref gate, classes on); s943, s916 (Old Mournhold water) | PASS, PASS (0ed2), PASS | **s1452** to **s1454** (never run); the 59-plan tribunal slice has never run |

## Bloodmoon

| Beat | Two-player proof | Last result | Gap → owner |
|---|---|---|---|
| The boat to Solstheim, alone and as a party | s456, s465 | PASS, PASS | |
| Fort Frostmoth's attack (BM_Smugglers 93 to 100, BM_CariusGone) | s720 | PASS | before 93: **s1743** (never); the Rumors and Ingmar openers: **s1882** (never) |
| The Skaal's trust and the stones (BM_Stones, BM_Water, the six rituals) | s721, s729 | PASS, PASS (0ed2) | |
| The Test of Wisdom (BM_Trial) | s722 | PASS | |
| The werewolf siege of the village (BM_SkaalAttack) | s723 | PASS | |
| Lycanthropy, stay or be cured (BM_LycanthropyCure) | s724 | FLAKY (OT3-1028) | |
| Hircine's Hunt: the abduction and the aspect (BM_WildHunt) | s725, s726 | PASS, PASS (0ed2) | |
| Raven Rock, the colony stages (CO_*, ColonyState) | s987, s462 | PASS (0ed2), PASS | the co_ line past CO_1 → Legion, Cult, EEC, Blades (s1140-1159) |
| The fort's morale (BM_Morale) and Carius's people | **s1743** (10, 20 and the two partners), **s1881** (10 to 110, both endings) | never | Nuncius's death (200) |
| Karstaag, the frost giant (BM_FrostGiant1/2) | **s1744** (1: 10, 30, 40, 85, 100) | never | the trolls, the creatures' talk; BM_FrostGiant2 (the werewolf's siege): **s1885** (never) |
| The draugr, the Falmer, the Bloodskal blade, Brodir Grove, Tymvaul | **s1745** (all but the Bloodskal blade), **s1882** (the blade, Ingmar to 30) | never | Aesliip (a creature speaks); Ingmar's duel: **s1884** (never) |
| Skaal side quests (the bear hunt, the wolf-giver, the mead hall, the ceremony) | **s1462**, **s1463**, **s1465**, **s1746**, s1221 | never; s1221 PASS | a run |

The 67 plans of the `bloodmoon` slice have never run in the matrix (the coordinator's run below).

## Main side quests

| Quest | Two-player proof | Last result | Gap → owner |
|---|---|---|---|
| Fargoth's ring (MS_FargothRing) | s440, s441, s433, s202 (three at once) | PASS x4 | |
| Fargoth's hiding place (MS_Lookout) | s406 (party gaps), s184 | PASS, PASS | |
| Vodunius Nuccius (MS_Nuccius), a per-character disable | s242, s428 | PASS, PASS | |
| The greedy slaver (TG_SS_GreedySlaver) | s460, s810 | PASS, PASS | |
| Imperial Cult's silver staff (IC18), a personal day counter | s977 | PASS (0ed2) | |
| The Dwemer puzzle box, the Sixth House notes | s493 (A1_2) | PASS | |
| The Daedric shrines (DA_Azura ... DA_Sheogorath, 7) | s1260-s1266, one per shrine | PASS x7 (12-04) | |
| Ahnassi's romance, Umbra, the Arenim tomb | s1268 (the first arc), s1267, s1269 | PASS x3 (12-04) | Ahnassi past the first arc: audit only |
| The vampire clans' quests (VA_*, 13) | the first contract of each clan: s1722 Quarra, s1723 Berne, s1724 Aundae (written 2026-12-22, OT3-1039); the other 10: none, the planner marks 12 of the 13 unplayable | **never** | systems (s1240-1259), with the vampirism they need |
| Travelling encounters (MV_*, 30: escorts, pilgrims, traders) | s123, s340 (an escort's follow, generic), s1270 (the paralyzed barbarian) | PASS x3 (12-04) | the other 29: audit only, **never played** ([side-quests.md](quest-audit/side-quests.md)) |
| Town and house quests (town_*, the 16 settlement lines) | none | **never** | audit only ([side-quests.md](quest-audit/side-quests.md)) |

The 105 plans of the `misc` slice, which hold every quest above, have never run in the matrix. [quest-audit/side-quests.md](quest-audit/side-quests.md) judges the side
quests one by one from the retail data (2026-12-22). An audit is not a played run.

## Systems

| System | Two-player proof | Last result | Gap → owner |
|---|---|---|---|
| Vampirism: infection, incubation, sun, clan lair, the cure | s728 | PASS | |
| Lycanthropy: the change seen by a friend, kills kept, attacked on sight, the cure | s459, s621, s636, s724, s723 | PASS, PASS, PASS, FLAKY (OT3-1028), PASS | |
| Crime: theft, witnesses, bounty, pursuit, arrest, jail, a fine paid after a relog | s125, s525, s528, s560, s653, s78, s126, s182, s652, s654, s474 | all PASS (s78 0ed2) | |
| Travel: silt strider, alone and as a party | s181, s435, s407 | PASS x3 | |
| Travel: boat (Solstheim; Seyda Neen's boat is measured by s905) | s456, s465 | PASS, PASS | |
| Travel: Mages Guild guide | **none** | | → systems (s1240-1259) |
| Travel: Mark/Recall, Divine and Almsivi Intervention | s452, s464, s718 (Almsivi held in the Dome), s122 | PASS x4 | |
| Travel: Propylon chambers, the Vivec gondolas | s1244 (Propylon) | PASS (12-04) | the gondolas → s1240-1259 |
| Rest and time: a personal clock, no rest mid-fight, sleep heals, spawns on sleep, the next day | s135, s137, s150, s345, s427, s453, s782 | PASS x7 | |
| Trade and merchants: barter, one stock, fixed stock, rent, 1,000 trades, item states | s108, s442, s443, s161, s401, s831, s472, s461, s463, s466, s1030 | PASS (s831 0ed2); **s1030 FAIL** (OT3-1022) | |
| Containers and loot: own copy, fresh containers in held cells, levelled lists, stashes, quest items | s31, s320, s913, s201, s591, s690, s770, s429, s127 | PASS (s913 0ed2) | |
| Death and respawn: drowning, a friend sees it, downed and revived, a weakened second death | s22, s77, s131, s451, s204, s205, s221, s312, s631 | PASS (s77 0ed2) | |
| Party credit: kill credit, stage gaps, level blows, a bystander | s198, s406, s437, s936, s430, s223, s475 | FLAKY (OT3-1026, fixed by `42355eb8`), PASS, PASS, PASS (0ed2), PASS, PASS, PASS | |
| Phases: per-viewer disables, a phase's voice, forks, gated enables, world flags | s206, s638, s761, s835, s700, s462, s660 | PASS x7 | |
| Relog and restart persistence | s203, s242, s428, s153, s780, s620, s175, s178, s119, s157, s840, s425, s426, s427 | PASS (s840 0ed2) | |
| Services the bot opens but does not drive (training, spells, spellmaking, enchanting, repair) | s431 (five trainings in a row, honest-player checks) | PASS | spellmaking, enchanting, repair for two players → s1240-1259 |
| Script classes on (Phase 3) | s210 to s215, s225, s860 to s865, s965 | PASS (s861, s863, s965 0ed2) | the faction lines and the matrix with classes on → each domain, with HARNESS_SCRIPT_CLASSES=1 |

## The whole game in the quest matrix (`fullgame`)

`fullgame` (`_qmrun.mjs PRESET_GROUPS`, OT3-1030) selects every plan the generator produces: 772
on the retail masters (Morrowind, Tribunal and Bloodmoon; quests, rank-ups and readmissions), in
the seven slices. The estimate uses the f8a771dc fit (`soloSeconds`; pair is `PAIR_FACTOR`, 2.04
times solo):

| preset | plans | with steps | steps | solo (est.) | pair (est.) | pair-run before |
|---|---|---|---|---|---|---|
| `main` | 104 | 104 | 273 | 1.3 h | 2.7 h | 97 plans (f8a771dc) |
| `guilds` | 160 | 156 | 416 | 2.0 h | 4.1 h | the 32 fg_ plans |
| `houses` | 133 | 130 | 450 | 2.0 h | 4.1 h | never |
| `imperial` | 144 | 139 | 294 | 1.5 h | 3.1 h | never |
| `tribunal` | 59 | 57 | 264 | 1.1 h | 2.2 h | never |
| `bloodmoon` | 67 | 67 | 398 | 1.6 h | 3.2 h | never |
| `misc` | 105 | 102 | 380 | 1.7 h | 3.4 h | never |
| **total** | 772 | 755 | 2475 | 11.2 h | 22.9 h | 129 |

The fit comes from main-quest and Fighters Guild plans. Tribunal and Bloodmoon plans have more
script and kill steps, so they may run slower.

### Two players, all 772 plans: model on the real server, no browser (2026-12-23)

**This was not played.** The real server ran with the retail tables and script classes on. The game's own part (dialogue filters, scripts,
deaths) was a stand-in, waits were shortened, and nobody walked, fought or drew anything. It finds faults of the server's rules and of the
runner. It says nothing about the engine, the simulator's bodies, the picture or how long anything takes. No run of two players through the
fast matrix has been made in a browser yet. The newest run is of 23 December, 18:28 to 19:15 UTC, on efe7d312f, with quest plans and tables made
new from that state, in eight pieces for each kind of pair:

| Model, no browser, efe7d312f | passed at the first try | stops in the original too (not played) | passed only when replayed alone | defects | leaks |
|---|---|---|---|---|---|
| Two strangers | 757 | 15 | 0 | 0 | 0 |
| Two friends (party) | 757 | 15 | 0 | 0 | 0 |

The runs of the same day before it:

| State | two friends: passed / original / alone only / defects | two strangers | plans |
|---|---|---|---|
| about 05:45 UTC | 737 / 15 / 18 / 2 (fg_rathunt 100, co_13 20) | 755 / 15 / 2 / 0 | of 04:03 |
| 451329f78, 09:17 and 09:29 UTC | 750 / 15 / 7 / 0 | 755 / 15 / 2 / 0 (b8_meetvivec 25, ht_monopoly 10) | of 04:03: 285 of the 772 have changed since |
| 65b8c54f, 16:20 UTC | 752 / 15 / 5 / 0 | one piece only: 97 of 97 | its own |

- **Deaths inside a script step** (nine plans since 609236ef6: eb_pest 35, bm_draugr 80, bm_frostgiant2 70, bm_skaalattack 20, tr_assassins 90,
  bm_smugglers 97, bm_beasts 30, co_9a 50, co_10 30): in the run on 65b8c54f the leader did not wait for the friend there, and in the first three each
  killed their own. Mended in the runner (5f0ae3915). In the newest run both friends count every rat, atronach and troll of these three.
- **Two friends, each their own:** the six rats of ms_badpets are bought in a menu, and a choice in a menu is not credited to a friend.

- **The two defects of the morning** were the runner's. In fg_rathunt 100 the leader struck a rat in the second room 9 ms before the friend had come in, so it
  was not the friend's; the friend then waited at a place whose rat lay dead already. co_13 20 came and went: the leader spoke to Falco 36 ms before
  the friend had come out of the mine, so the friend got no credit and stood before him without the count and the note. The leader now waits for the friend
  before a blow and before a talk, and neither plan has stopped since. That both friends count all ten raiders is held by `raidersoftwo.test.ts`.
- **Passed only when replayed alone:** two characters who had played other plans before stopped, two fresh ones did not. The nine stops of the run on
  451329f78 were traced one by one: finding 2090. Seven are the game's own lines for somebody with that record (gold in the pack, a faction, an open question);
  the runner accepts those menus and wins a speaker over since 7683149e3, and none of them stops any more.
  Hannat and Wulf were hidden in the leader's world, because only the friend had been shown them: the known party rule. One of the morning, tr_shrinedead 50,
  was a fault of the server: finding 1648.
- **Leaks between the strangers:** none found in journals, gold and the stored facts of people and objects (5036 comparisons in the newest run, 5069 and 5064
  before). 105, 121 and 56 facts changed while their owner did nothing; all of them are of a quest that character had taken a step of. In a second run of 303 plans six false facts were planted
  (two shown, two dead, two hidden), and all six were reported. In a third run (168 plans) six more were planted (two people moved, two changed chests or bodies, two copies of a
  fight), and all six were reported; the 149 real changes were each of the character's own quest. **Not covered by this model:** a real quest that moves a person or
  puts an item into a chest or on a body (see "Things and moved people, line by line" below). The comparison would show such a leak, but the model never makes one of its own (its run made 190 deaths, 18 hides
  and 517 shows, no move and no item). Server tests hold those two for single cases, not plan by plan: `relocate.test.ts` (who was moved stands in the new place for the mover, in the old one for
  others), `questinventory.test.ts` and `crowdquests.test.ts` (a quest's gift is the character's own), `guildhouseplans.test.ts`
  (everything a guild or house quest moves, shows or fills is listed as the character's own; it reads the tables and plays nothing).

### Which journal stages are played (2026-12-24, OT3-3418)

**In short: 772 quests have a plan to an end. 3,092 of the 3,359 journal stages are in a plan, 25 of these only in plans written by hand on 24 December, which nobody
has run yet. 235 are written by nothing in the game, 25 cannot be reached.** Counted over the plan lists of 23 December, 19:40 UTC, and the hand-written list. A stage in a plan is not yet a stage played in a browser: see the sections around this one.

| Stages with a journal entry | number |
|---|---|
| in the 772 plans | 2518 |
| only in the 405 plans that `--endings` adds (other ways through a quest) | 472 |
| only in the 72 further plans of `quest-plans.mjs --branches`, which `run-quest-matrix.sh` does not play | 77 |
| no dialogue line and no script writes them | 235 |
| only in the 22 plans of `quest-plans.mjs --hand` (`run-quest-matrix.sh --fast --hand`): written, **not run** | 25 |
| played apart from the plan lists | 2 |
| a page in the journal only: the line asks for a quest that already stands there or further, so nobody ever stands at the stage and no plan can be judged by it | 5 |
| cannot be reached (an earlier line always answers first, or the script stops before it) | 25 |

The last five rows were read from the game's lines and scripts, not played.

- **The 25 of the hand-written plans** (`server/tools/quest-handplans.mjs`): for a woman b7_aryonhort 50, b7_drathahort 5 and 50, hh_disguisedarmor 11,
  mv_victimromance 100 and 110; b7_baladashort 30, tg_manorkey 50 and 70, town_balmora 30, fg_duniraisupply 50 and 100, town_sadrith 80, 85 and 90, ms_estatesale 40,
  mv_runawayslave 140, mv_strayedpilgrim 27, il_protectentius 200, eb_invisible 140, tr_shrinedead 116; and four that were open until now: bm_smugglers 50 (a guard
  of Fort Frostmoth who likes the character), hr_honorchallenge 80 (Ondres Nerano beaten, not killed), hr_calderadisrupt 50 (Dahleena set free), mv_banditvictim 105
  (the heirlooms brought by somebody Aeta has never spoken to).
- The browser runner has no command that makes its character a woman or presses a bribe: the five plans for that (7 of the stages) only the model can play. The other 17 it can try.
- **A page only:** b7_aryonhort 40, tr_mazedband 30, bm_frostgiant1 20, bm_airship 75 (the same line goes on to 100), va_vampcult 70.
- **New among those that cannot be reached:** cx_backpath 60 (with 200 to 219 health no menu is offered), tg_overduepayments 50 (it asks for 30, which nothing writes),
  ms_blackdart 35 (the line asks for a variable the speaker's script does not have), mv_thieftrader 90 (the script waits for Ald-ruhn and runs only far from it), and
  tg_ss_generosity2 30: Velanda Omani's menu has a wrong quotation mark in the game's own files and OpenMW reads none of it, so she asks for the deed and there
  is no answer to give (OT3-3483; mended when the content is loaded, finding 2581, not baked yet: then it can be reached). The quest itself ends as before. The 20 older names are on OT3-3418.

The two played apart are lines every player meets: Caius' answer from level 3 on (A1_4_MuzgobInformant 30) and Dagoth Ur's last menu (C3_DestroyDagoth 5).

**Those two, inside the main quest** (model, no browser, the state of 19:27 UTC with script classes on): 14 main quest plans in three stretches, A1_4 to A2_2, A2_3 to A2_6, and
B8 to the end at C3_DestroyDagoth 50. The journal between the stretches was set by the test, so this is not one unbroken run.

- Alone: 14 of 14 passed.
- Two friends: 13 passed at the first try, and the last (B8_MeetVivec) when it was played again. The test had put the friend at a stage of Redoran's Hortator quest that nobody can stand at.
- The friend was given Caius' 30 although below level 3, and Caius then sent both on. Dagoth Ur's menu each had to answer for themselves; 20 and 50 followed for both.

### The other ways through the quests, by two (2026-12-23, OT3-2809)

The 477 further plans of `quest-plans.mjs --branches` (397 of the 405 of `--endings` are among them; the other 8 were played apart and passed, by friends and by strangers), each played by two friends and then by two strangers. Same model, same limits: nothing was
played in a browser.

| Model, no browser, 19:50 to 20:23 UTC | plans | passed at the first try | passed only when replayed alone | stopped | leaks |
|---|---|---|---|---|---|
| Two friends (party) | 477 | 464 | 2 | 11 | 0 |
| Two strangers | 477 | 474 | 2 | 1 | 0 |

The runner had called two steps of the friends leaks (MV_CultistVictim 45, MV_DeadTaxman 30). Both were the server's credit, and it no longer does.

The stops, one by one:

- **A fault of ours, mended:** finding 1649. The friend beside the one who frees Malexa (MV_CultistVictim) stood at 45 for good. No plan stopped on it: it showed in the server's log.
- **The model's haste:** MV_VictimRomance 115, TG_SS_GreedySlaver 50, MV_ThiefTrader 105, HT_DwemerLaw 120 and 130 (and MV_DeadTaxman 30 at the first try). The friend spoke to the next person 0.1 s after
  the credit; the server sends the item 1.5 s after it to somebody who is talking. With 2.5 s between the two, all of them passed.
- **The count of the clan war stays each vampire's own** (finding 036): VA_VampCountess 70, VA_VampAmulet 50, VA_VampHunter 110. The friend who did not strike the last blow has fewer than the
  twelve the clan's head asks for, and has to kill the rest.
- **No player can play it:** MS_HolyElf 200 asks for Holmar's death after stage 100, where his own script takes him away.
- **The runner's, mended:** TG_SS_Generosity1 110. The step credited to the friend had also put the Bal Molagmer glove on the leader; the friend now puts on their own, and it passes.
- **The runner's:** BM_WolfGiver 120. The victim of the step had already died in the step before. Both characters had reached 120.
- **After other plans only** (friends): A1_6_AddhiranirrInformant 60 asks for a purse below 300 gold, and an earlier plan had filled it.
- **After other plans only** (strangers): CO_7 110 stopped for two who had both played CO_8 before it, an order the game does not allow, and MV_VictimRomance 115 for one of two.
  Two fresh characters played both to the end.

### What a friend has to do again: whole lines as a party (2026-12-23, OT3-2757)

**This was not played either.** The same model on the real server, retail tables, script classes on, `server/test/latejoin2757.test.ts`; the limits
above hold. Nobody was given a stage of a quest of the line, so a quest that is shut for somebody shows. "Alone" = played afterwards without the
party. Main quest, Bloodmoon and Tribunal ran on be9a49a1b, the Mages Guild on 470b760da with the newer plans. The three Houses and the
Thieves Guild ran with `careerlines.test.ts` (OT3-1063) and their side quests: the leader gone in the middle of a quest on 9fc409d54, everything else on c6bf5f14c.
There "comes half-way" means after a third of the line.

| Line | In the party from its first line, or the leader leaves for good | Comes half-way | Third of a party, away for a stage or two again and again | Stays shut |
|---|---|---|---|---|
| Main quest (Caius to Dagoth Ur) | alone: Ules's vote, the Hlaalu Hortator title, B8_All_Hortator | alone: every quest, those done together too | alone: nearly all (away 36 times) | the votes of Morvayn and Venim, once the leader became Redoran's Hortator before the friend had them: finding 1604. They cost the short way to Archmaster, not the main quest |
| Tribunal (first test to Almalexia's end) | nothing | alone: every quest | alone: nine quests (away 20 times) | nothing |
| Bloodmoon, the Skaal's side | nothing | alone: every quest | alone: nearly all (away 28 times) | nothing in this walk, played again on d60f77f87 (the first run gave whoever began BM_Trial the end of BM_Stones for nothing, and BM_CariusGone stood at 30 because of that). Somebody who has Korst Wind-Eye end BM_Draugr before they end BM_CariusGone can still lose it: finding 1604 |
| Mages Guild | nothing | alone: every quest | alone: nearly all (away 13 times) | nothing |
| House Redoran (37 quests) | nothing; the leader gone in the middle of a quest: at one place of eight four quests, at another two | alone: every quest | alone: 35 (away 26 times) | nothing |
| House Hlaalu (31) | nothing | alone: every quest | alone: 30 (away 23 times) | nothing |
| House Telvanni (31) | alone: HT_FireAndFaith; its first line is its last | alone: every quest | alone: every quest (away 20 times) | nothing |
| Thieves Guild (30) | nothing | alone: every quest | alone: every quest (away 17 times) | nothing |

- **All eight lines come to their end** in every one of these cases, for everybody who is still there.
- **The leader leaves for good:** half-way between two quests, and in the middle of a quest at twelve places of the main quest and eight of each other line.
  The second one leads on, and first plays alone what they are behind in.
- **Why a friend has to do things again:** the first line of a quest is each player's own, and only what somebody stands beside is credited. Who is away
  while a quest begins and ends plays it themselves later; nothing hands it to them.
- **What the runs found:** finding 1605 (strangers had killed Krish, whom Bloodmoon has you talk to). Eight parties of three at the same quest at the
  same time wait for each other at the two goblin chiefs of Mournhold; one party gave up after 37 seconds in the first run and got them in the next.
- **Command:** `LATE_LINE=main LATE_LEAVES=12 npx tsx --test test/latejoin2757.test.ts` (`tribunal`, `bloodmoon`, `guild` with 8). The test knows the two
  votes that stay shut by name and fails on any other, and also when one of them opens. The Houses and the Thieves Guild: `careerlines.test.ts`.
- **The other guilds** (Fighters, Legion, Temple, Morag Tong, Imperial Cult; the Mages again): the table in `docs/quest-audit/guilds.md`.

### All 750 playable plans with four strangers at the same quests: the same model, no browser (2026-12-23, OT3-3050)

**This was not played either.** The limits above hold here too: a stand-in for the simulator, nobody walks, fights or draws. State: `b6c79d5aa`
(the tip of 08:28 UTC with `questcrowd.ts` of `7ddf55ea0`), tables scanned from the same state, script classes on, no other players. The six rows
finding 2094 changed later that morning (`44b30227c`) are not in it.

One character plays each plan alone, and then again while four strangers are at it; then two characters who are no party play it side by side, both ways too: at each step a stranger takes the same quest and goes to that
place, talks to the same person, or strikes the same victim.

| | plans | ended |
|---|---|---|
| One character alone | 750 | 750 |
| One character with the four strangers | 750 | 750 |
| Two strangers side by side on the same plan, nobody else | 750 | 750 (both of them) |
| The same two with the four strangers | 750 | 750 (both of them) |

- **Finished differently: 0. Leaks between characters: 0.** Around the one character the strangers landed 777 blows that killed (788 more met nobody they
  could strike) and had 357 conversations (39 more did not come about); around the two, 862 (2212) and 726 (58).
- **Time,** added over all plans, with the strangers and without them: one character 1,293 s and 1,272 s, two side by side 3,501 s and 3,390 s (shortened
  waits; no measure of the game's own pace).
- **One character: ten pieces of 75. Nine are plain passes. The tool marks the tenth NOT A RESULT:** all its 75 plans ended, but the machine's test memory was
  full and held the connections back (answers after 2 s while the server's loop was never held up for more than 0.27 s). That can stop a plan and
  cannot finish one, so its plans are counted here; its seconds say nothing.
- **Two side by side: fifteen pieces of 50, all plain passes.** In the first the stand-in's connection answered up to 1.9 s late (cause not shown), so its seconds say nothing.
  Pieces 8 to 15 were played in the afternoon on the same state as the first seven.
- **Command:** `bots/questcrowd.ts --all --part 1/10 --bots 0 --rivals 4 --modes solo` (`server/bots/README.md`), 1/10 to 10/10; `--part 1/15 --modes pair` to 15/15.
- **What the stand-in left out then:** the server did not send it a cell again when somebody's quest changed that cell, and its connection was
  compressed, which the real simulator's never is (`mwmp/websocket.cpp`). Both are mended since. With the mended stand-in
  one character has played all 750 again, on `65b8c54f5`: alone 750 of 750, with the four strangers 750 of 750, no leak, no fault. The two side by
  side have not been played again.

#### 94 of these plans among 100 players (2026-12-23, OT3-3050)

The same model, the mended stand-in, state `65b8c54f5` with script classes on. The plans: the first ten of the main quest and up to six of every
other quest line, Tribunal and Bloodmoon with them. Around them 100 players who fight, trade, talk and travel, and 14 strangers who come to the same
steps and talk, strike the victims, rob chests, pick pockets, buy out traders and loot bodies.

| | plans | ended |
|---|---|---|
| One character alone | 94 | 94 |
| One character among the 100 and the 14 | 94 | 94 |
| Two strangers side by side, nobody else | 94 | 94 (both of them) |
| The same two among the 100 and the 14 | 94 | 94 (both of them) |

- **Leaks between the characters of the plans: 0.** In both runs together the strangers killed 333 victims, robbed 38 chests, picked 44 pockets, bought 8 things and looted 20
  bodies; most of their other tries met nobody or nothing. The things a plan needs are put into the pack by the runner, so this shows that thieves
  around do not stop a quest, not that the thing itself can still be had.
- **The tool said FAIL for the pair run, for a fault of its own:** one of the 100 wrote a stage of `co_10` it had no right to, the server refused it
  (finding 1602, `quest.talk_journal_corrected`), and the tool missed it afterwards as lost. Its ledger knows refused stages now.
- **Delay in the tool's own process, no measure of the live server:** the server's loop p50 6 ms, p99 49 ms (one character) and 60 ms (two); a
  player's ping answered within 6 and 9 ms (half), 987 and 316 ms (99 of 100). An earlier run on the same state had 8.8 s (99 of 100) in the pair
  half; it did not come again and its cause is not known. Memory 1.4 GB for everything together.
- **Not covered:** 200 players around the plans; the real simulator.

### Things and moved people, line by line: does a stranger notice (2026-12-23)

**This was not played either.** `server/test/leaks1990.test.ts` runs the real server with the retail tables and script classes on; the pages and the
simulator are stand-ins that send what the game would send. Character A sets off every line, one by one. Three strangers watch: one stands in the room, one stands
where the person or thing goes, one comes in at that moment. What each is told, what each can take or talk to, and the whole record of each is compared
with before. A leak of each kind is planted first (a person moved for a stranger, the move told to a stranger, a gift in the shared row, a gift in a stranger's record), and the test sees all four.

| What a quest does | lines | quests | leaks |
|---|---|---|---|
| gives into A's own pack or takes from it (rewards, things handed in) | 974 stages | 531 | 0 |
| puts a thing on somebody or into a chest, or takes it away | 480 | 194 | 0 |
| brings or takes away a thing that lies in the world | 186 | 22 | 0 |
| moves a person (54 to another cell) | 85 | 36 | 0, but finding [1990](sp-with-friends/1990-moved-for-me-while-a-stranger-stands-beside-them.md) |
| shows, hides, kills, locks, opens | 3370 (415 change nothing for A either) | 162 | 0 |
| the same lines from the simulator, without a name | 3862 | 315 | 0 (400 hide what a new game hides for everybody, 208 the simulator holds back itself) |
| things and people with a friend in A's party, the leader's line and the friend's | 565 each | 212 | 0 for strangers |
| all of it by one of a party of two, whose friend has not begun the quest: is anything of it the friend's (once the leader does it, once the follower) | 3862 each | 315 | 0 |
| all of it on one character, an hour of game time later, after a crash, and then B does it too | 3826 | 314 | 0 |

- **Moved people:** in all 54 cases B still finds them at home and can talk to them, and A finds them in the new place and can talk to them there, also while
  B stands beside them. Before finding 1990 was mended, A was refused in 5 of the 54.
- **The friend:** standing at the same step, the friend has a moved person in the new place too (72 of the 85 lines), else at home; never in both and never in neither.
  A thing a quest lays somewhere stays the one's who did it.
- **A friend who has not begun the quest** stood beside 2688 changes: their record stays as it was, and after the party their world is the one from before in all 479
  cells. Meant to be so: while they follow, they see the leader's world, and whoever stands beside a death gets a share of the quest's thing on the
  body (three lines: Dandras Vules, the draugr Aesliip, Dagoth Vemyn).
- **Not covered, and why:**
  - bm_morale's drink for the soldiers names nobody in the tables; it was tried on 3 soldiers and 11 publicans instead (14 cases, no leak).
  - Lines in the rooms of character creation: everybody is alone there, with no simulator.
  - A person who walks to the new place (AiTravel) keeps no fact on the server. The walk is the simulator's and needs a running game.
  - Things placed at the player's feet by a script: only four rings that cast a light (finding 1761).
  - B's own next step was asked as "is the talk granted", not as the line the game then chooses. An hour of real time was not waited for.
  - The crash came after everything had been written to disk. What a kill between two writes does is not in this test.
- With `OMW_MWDATA` set to a retail folder the test takes about 7 minutes; without it, it is skipped.

### Quests that clash: one needs somebody whom another kills, hides, moves or leads away (2026-12-23, OT3-1063)

**This was not played in a browser.** Two characters on the real server with the retail tables and script classes on, a model of the page
(`server/test/questclash.test.ts`, the list from `questclash.ts`). 712 such pairs of quests in the three games. Each is played with the other
quest done first, half-way, and in the same minute.

- **As strangers:** all 712 pairs, 2,136 runs. Nobody was stopped.
- **As two friends of one party, each of them leading once:** all 712 pairs, 4,272 runs. No quest stopped for good. While the friend walks in the leader's world they
  often cannot see somebody their own quest needs (about 2,600 steps). They play that step after the party has parted, or lead themselves.
- **Two endings of one quest among friends** (The Barbarian and the Book, the Hlaalu list of Mournhold): when the one friend kills those whom
  the other should talk to, the deaths count for both, and the quest ends the way of the dead. For the Hlaalu list this was run to its end
  (18 cases): who stood there gets 170 from Tienius Delitian; who was in another room of Mournhold has the man alive, can still warn him, and gets 100.
- **What a full run still names:** BM_WolfGiver_a (see finding 1604) and IC13_Fight, the note that one has made Cunius Pelelius angry. A friend credited with the donation's next step cannot get it any more;
  the donation itself goes on. Two gifts to Han-Ammu (B4_Robe, B4_WarAxe) after he has become ashkhan: read, he needs no more.
- **Not in the model:** the walk of people, fights, and scripts that run by themselves on the page. That Dilborn's script closes his quest
  after those deaths is read, not run.
- The suite plays three of the pairs; `CLASH_ALL=1` plays all of them, about three hours.

### The same in the original

Stages the matrix cannot reach because retail Morrowind cannot either. They are no gap of ours, and a plan that writes one by a
hook proves nothing about it.

- **tt_hassour 50:** the script that would write it at Dagoth Fovon's death (bill_tt_dagoth_fovon) is attached to nobody. He dies,
  the journal stays at 10, and Tuls Valen's next line gives 100 because he counts the dead.
- **tt_mawia 50:** the same with bill_tt_delvam_andarys, which nobody carries. Tharer Rotheloth counts Delvam Andarys among the dead and gives 100.
- **cx_backpath 65:** Yagrum Bagarn's answer wants less than 200 points of health, and his line for exactly that health (from stage 25 on) always comes first.
- **cx_backpath 60:** the answer wants 200 to 219 points, and the question before it is only asked from 220. Stages 50 and 55 are planned, with the health their lines want.

### The fast way first

`run-quest-matrix.sh --fast` plays the same 772 plans through s2073 in about 3 to 5 hours for both modes
instead of 34 (estimated, no fast run yet): about ten plans to a character, six browsers in one world,
slices that go on. The commands, the order and what it cannot show are in `wasm-build/mp-scenarios/QUESTBOT.md`,
"The fast matrix". The commands below are the old way: a new character and browser for every plan. Use them
for single plans that need that.

### Commands for the coordinator

Run these from the pinned sweep worktree of a TEST_HOOKS bake, on a quiet machine (CLAUDE.md
"Sweeps"). Each slice is one `run-harness.sh` call with one lane and no retry. A stopped run
resumes: a slice whose JSON exists is skipped. Output goes to `quest-matrix/full-<head>[-classes]/`.

```
cd <pinned sweep worktree>
# the time it will take (plans generated from MWDATA_DIR or play/mwdata; nothing runs)
bash ci/jenkins/run-quest-matrix.sh --presets fullgame --estimate
# the dry run: the 14 harness calls (7 slices solo, then pair)
bash ci/jenkins/run-quest-matrix.sh --presets fullgame --dry-run
# the whole game, script classes off, then on (about 34 h each, solo + pair)
for CLS in 0 1; do
  HARNESS_SCRIPT_CLASSES=$CLS ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
    bash ci/jenkins/run-quest-matrix.sh --presets fullgame
done
cat quest-matrix/full-<head>/summary.txt quest-matrix/full-<head>-classes/summary.txt
```

- **Pair only, the never-run slices first** (the two-player answer for the faction middles and
  the expansions, about 16 h):
  ```
  ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 bash ci/jenkins/run-quest-matrix.sh \
    --modes pair --presets "guilds houses imperial tribunal bloodmoon misc"
  ```
- **One slice in one s710 run**:
  ```
  QUEST_MATRIX=1 QUEST_MODE=pair QUEST_PRESET=tribunal SCENARIOS=s710 HARNESS_LANES=1 HARNESS_RETRY=0 ...
  bash ci/jenkins/run-harness.sh
  ```
  `QUEST_PRESET=fullgame` in one s710 run selects every plan, but a pair run of it is about 23 h,
  over the 720-minute `QUEST_BUDGET_MIN`. Use the script instead.
- **The new line-end scenarios** (no rebake: scenarios only):
  `SCENARIOS="s494 s495 s496"` on the images already built.
- `summary.txt` holds one `MATRIX <mode> 772 plans: {...} B {...}; leaks n` line per mode, for
  GATE-EVIDENCE-V2. Every `blocked` row and every leak becomes a ticket (OT3-1030's method).

## Gaps by owner domain

| Domain (scenario ids) | Gaps |
|---|---|
| Main quest (s1100-1119) | none uncovered. Optional hand-written scenarios for the Sleepers and A1_3 to A1_11 (matrix-only). |
| Mages, Fighters, Thieves (s1120-1139) | the Mages and Thieves middles; the Fighters middle's re-run; the rank-ups and readmissions. s495 and s496 passed since. |
| Legion, Cult, EEC, Blades (s1140-1159) | the Legion middle; the Imperial Cult's middle and end (IC29_Crusher); Morrowind's EEC line (eb_); Bloodmoon's EEC past CO_1 to CO_13 and CO_Estate; the 14 Blades trainer quests. s496 (the Legion half) is written, never run. |
| Temple, Morag Tong, Ashlanders (s1160-1179) | the Temple's middle (the pilgrimages) and end; the Morag Tong's middle (writs, Sanguine items, Dark Brotherhood contacts); the Ahemmusa, Zainab and Erabenimsun side lines. s494 passed since. |
| Hlaalu, Redoran, Telvanni (s1180-1199) | the ends are done (s1180 to s1182). Each House's middle: the order of value is in [houses.md](quest-audit/houses.md). |
| Tribunal (s1200-1219) | a passing run of s1741, s1742 (TR_Bamz, TR_Assassins), s1748 (Karrod after a relog), s1569 (TR_MHAttack), s1450 (TR_Blade) and s1452 to s1454 (the Mournhold side quests): all are written. |
| Bloodmoon (s1220-1239) | a first run of s1743 to s1747, s1881, s1882, s1884 (Ingmar's duel), s1885 (BM_FrostGiant2), s1462, s1463 and s1465: all are written. Audit by quest (not a played run): `quest-audit/bloodmoon.md`. |
| Systems (s1240-1259) | Mages Guild guide travel; Propylon chambers and the Vivec gondolas; the vampire clans' quests (VA_*); spellmaking, enchanting and repair for two players. Covered but FLAKY: s724 (OT3-1028). |
| Side quests (s1260-1279, s1891-1896) | 29 of the 30 travelling encounters (MV_*), the 16 town quests (town_*), most MS_ quests. The misc slice holds all their plans: run it in pair. |

Acceptance (OT3-1030): the map has no uncovered line or system, and the last release head's
matrix pair run and sweep have no FAIL on them. Today, 30 rows are uncovered, the matrix's pair
run covers 129 of 772 plans, and s1030 fails on 88b3e8a1 (OT3-1022).
