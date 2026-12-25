# Audit Phase 1 coverage: the main quest and each faction's first contract, for two players

Date: 2026-12-22 (first written 2026-11-30 on `73ca34a1`). Scenarios as of OpenTES3 `8ab1a48c`.
Ticket: OT3-438. Module: "Full-game audit 2026-11-12: Morrowind as an MMO".

The whole game (every faction's whole line, both expansions, the side quests and the systems) is
mapped in docs/FULLGAME-COVERAGE.md (OT3-1030).

The audit's Phase 1 exit asks that **the main-quest kill gates (OT3-438) and the first contract of
each faction pass for two players**. This map names, for every main-quest stage group and every
joinable faction, the scenario(s) that prove it with two players, and the last result of each.

Sources:
- Scenarios: `wasm-build/mp-scenarios/` (`JOURNEY.md`, `QUESTBOT.md`, the `s*.mjs` headers).
- Last full sweep: `~/opentes3-work/logs/sweep-bada13b8.out` (2026-12-04, head `bada13b8`, on WebGL2
  and on WebGPU, 2 lanes, retry on).
- The hotfix proofs of 2026-12-04: `proof-f694ab05.out`, `proof-4af9ae17.out`, `proof-16cdd7c5.out`.
- **No scenario in this map has run since 2026-12-04.** The later runs (hotfixes 13 and 15) played
  other scenarios, so quest code changed since then is not covered by these verdicts.
- Quest matrix (s710, OT3-645): `qm-pair-f8a771dc.out` (the last full pair run, 2026-11-23, 129
  plans), `qm-solo-f8a771dc.out` (the last full solo run), and the partial solo runs
  `qm-solo-8fcd3763.out` (63 rows) and `qm-solo-64a381c7.out` (68 rows).
- Playtests: `playtest*-*.out` (s995, s996).

How to read the verdicts:
- **PASS 12-04** means it passed in sweep bada13b8 on both renderers. Any other head is named.
  This does not hold for single player: s300 to s304 and s781 drew on WebGL2 in both halves of that sweep (found 2026-12-23,
  OT3-1859: the harness neither asked those pages for WebGPU nor said so).
- **never** means the scenario has not run yet.
- A matrix row reads **seams** when the bot played the plan's dialogue path but met at least one
  hook (an item, kill, journal or travel seam). A pair row's `B` is the second player, one stage
  behind and beside A. Every pair run so far reported **leaks 0**: no step of A's moved B's journal
  or gold, and no step of B's moved A's.
- In every hand-written scenario below, the item fetch, the walk and some kills are seams too:
  `give:`, `PositionCell`, `hitn:` and `quest:`, each one logged. The dialogue, the result scripts,
  the server's records and the relogs are real.

## Main quest

| Stage group | Quest ids | Two-player proof | Last result | Matrix (pair f8a771dc, A / B) |
|---|---|---|---|---|
| Arrival and the tutorial | chargen | s590 (two new players at once, on the game's own scripts); s821 (a finished character leaves the census office) | both PASS 12-04 | not in the matrix |
| Caius: the package and the Blades | A1_1_FindSpymaster | s444 (the package by real clicks, two stages, the Blades "yes"); s996 (party playtest) | s444 PASS 12-04; s996 PASS 11-30 (88b3e8a1), skipped in sweeps | a1_1: seams / seams |
| **Caius's errands, the Blades' first contract** | A1_2 to A1_11, A1_V | **s493** (A1_2 to 20 by real dialogue, each player apart); **s1100** (A1_4 Sharn gra-Muzgob, the skull); **s1101** (A1_V, A1_6 Addhiranirr; A1_7 Huleeya's 50 by hook); **s1102** (A1_10 Mehra Milo); **s1103** (A1_11 Zainsubani); **s1650** (A1_7 played: A fights the racists, B persuades them, both escort) | s493, s1100, s1102, s1103 PASS 12-04; s1101 PASS 12-04 (f694ab05); **s1650 never** | 10 rows, all A seams; B seams 9, blocked 1 (a1_6 B@5: OT3-934, a runner fix since) |
| The Sleepers | A1_Sleepers_*, A1_SleepersAwake, A1_Dreams | **s1107** (the Sleepers), s1096 (the dreams, per character) | both PASS 12-04 | 17 rows A seams; B blocked 1 (a1_sleepers_neldris B@1: OT3-933, the shared-reset wait, fixed since) |
| Caius's orders: Dagoth Gares | A2_2_6thHouse | s594 (Caius's real "Orders" enable Gares for that character only); s445 (Gares OnDeath at stages 0 and 5: Corprus and 50 for the killer only); s835 (a gated enable for a returning character) | all three PASS 12-04 | seams / seams |
| The Nerevarine prophecies | A2_1 (Urshilaku), A2_3 (the Corprus cure), A2_4 (Milo), A2_6 (Moon-and-Star) | s492 (OT3-855: Sul-Matuul, Nibani, Divayth Fyr's cure, the Incarnate, two players a stage apart); **s1104**, **s1105** (the trials in the Urshilaku burial) | all PASS 12-04 | 18 rows A seams; B blocked 2 (a2_1_kurapli_zallay B@50: OT3-933; a2_4_miloprisonsafe B@100: OT3-935), both runner causes fixed since |
| Hortator and Nerevarine | B1 to B8 | s490 (OT3-854: the Urshilaku naming, a House each, Dram Bero's vote, Great House exclusivity); **s1106**; the tribe and House side lines per character: s1400 to s1405 | s490, s1106 PASS 12-04; **s1400 to s1405 never** | 48 rows; A blocked 1 (b6_omanihort A@50: the character killed in Dren's villa, OT3-909, toughen ladder since); B blocked 1 (b3_zainabbride B@20, OT3-933) |
| Wraithguard, front path | B8_MeetVivec | s491 (OT3-852: Vivec gives it to A only; B, without the facts, gets "uninvited") | PASS 12-04 | b8_meetvivec: seams / seams |
| Wraithguard, back path | CX_BackPath | s660 (OT3-644: the private kill of Vivec, Wraithguard as corpse loot, Yagrum); s933 (Vivec's dialogue lock, two talkers) | s933 PASS 12-04; s660 PASS 12-04 (f694ab05) | **not in the old filter**; phase1 adds it (below) |
| The Sixth House citadels | C2_Sunder; Dagoth Vemyn, Odrosal | s849 (OT3-849: Vemyn killed by A with B's blow, Sunder looted by both credited players); s964 (an ash vampire weakens only its killer's Dagoth Ur) | both PASS 12-04 | **c2_sunder not in the old filter**; phase1 adds it |
| Red Mountain | C3_DestroyDagoth | s446 (A, then B, destroy the Heart, both reach 20); s963 (OT3-850: Dagoth Ur fought to his death for A with B present, EndGame per character); s860 and s965 (the same with script classes on); s429 (one quest item for two characters); **s1108** | s860, s965, s429, s1108 PASS 12-04; s963 PASS 12-04 (16cdd7c5); **s446 FLAKY 12-04** (4af9ae17, see Gaps) | c3: seams / seams |

OT3-438's own two scenarios are **s445** (the Gares kill gate) and **s446** (the Heart in turn).
s445 passes. s446 has been FLAKY since the 12-04 runs (Gaps).

## Factions: join plus first contract

| Faction | First contract | Two-player proof | Last result | Matrix |
|---|---|---|---|---|
| Fighters Guild | FG_RatHunt (Eydis Fire-Eye) | s489 (OT3-853, real dialogue and the rats killed with real swings); s436 (hooks); s995 (party playtest); also s770 (the guild stash) and s841 (faction chat) | s489, s436, s770, s841 PASS 12-04; s995 PASS 11-30 (88b3e8a1), skipped in sweeps | fg_rathunt: A seams, B blocked@100 (OT3-933: B waited on A's rats, fixed since). The whole fg_ line is in the filter |
| Mages Guild | MG_BCShrooms (Ajira) | s480; s995 and s996 (party) | s480 PASS 12-04; s995 and s996 PASS 11-30 (88b3e8a1) | **not in the old filter** |
| Thieves Guild | TG_Diamonds (Habasi) | s481; also s460 and s810 (TG_SS_GreedySlaver) | all three PASS 12-04 | not in the old filter |
| Imperial Legion | IL_WidowLand (Darius) | s482 | PASS 12-04 | not in the old filter |
| Imperial Cult | IC1_marshmerrow (Synnolian Tunifus) | s483; also s977 (a personal day counter) | both PASS 12-04 | not in the old filter |
| Tribunal Temple | TT_Compassion (Tuls Valen) | s484 | PASS 12-04 | not in the old filter |
| Morag Tong | MT_WritOran (Eno Hlaalu) | s485; also s430 (a writ kill with a bystander); **s1162** (the writ in a party) | s485, s430 PASS 12-04; s1162 PASS 12-04 (f694ab05) | not in the old filter |
| House Hlaalu | HH_IndEsp1 (Nileno Dorvayn) | s488; s457 (one member, one outsider); s635 (strongholds per character) | all three PASS 12-04 | not in the old filter; the rest of the line: audit only ([houses.md](quest-audit/houses.md)) |
| House Redoran | HR_MudcrabNest (Neminda) | s486 | PASS 12-04 | not in the old filter; the rest of the line: audit only ([houses.md](quest-audit/houses.md)) |
| House Telvanni | HT_Muck (Raven Omayn) | s487 | PASS 12-04 | not in the old filter; the rest of the line: audit only ([houses.md](quest-audit/houses.md)) |
| Blades | A1_2_AntabolisInformant (Caius) | **s493** (new); s444 (the join) | both PASS 12-04 | a1_*: see the main quest |
| East Empire Company (Bloodmoon) | CO_1 (Carnius Magius) | s987 (OT3-851; the hand-in moves ColonyState for its player only); **s1142** | both PASS 12-04 | **not in the old filter** (it read `ee_`, which matches no plan; the Company's ids are `co_*`) |
| East Empire Company (Morrowind) | EB_Express (Llaalam Dredil, Ebonheart) | **s1147** (the two letters and the pay are each character's own) | PASS 12-04 | not in the old filter |
| Ashlanders (Urshilaku, honorary) | A2_1 and B1 | s492 and s490 | both PASS 12-04 | in the main quest's rows |
| Skaal (Bloodmoon, honorary) | BM_Stones, BM_Trial | s721, s722 and s729 (OT3-646, outside Phase 1) | all three PASS 12-04 | the bloodmoon slice |
| Clan Quarra | VA_VampCult (Volrina Quarra: kill Irarak) | **s1722** (OT3-1039); turning, the lair and the cure: s728 | **s1722 never**; s728 PASS 12-04 (f694ab05) | unplayable for the planner (it cannot make a vampire) |
| Clan Berne | VA_VampBlood (Raxle Berne: the Quarra blood potion) | **s1723** (both players take the game's one potion from its barrel) | **never** | unplayable for the planner |
| Clan Aundae | VA_VampChild (Dhaunayne Aundae: her son) | **s1724** | **never** | unplayable for the planner |

**One player alone.** In each of these scenarios A plays the whole contract while B only stands by,
so A's half is also the proof for a player alone. For the clans, `server/test/vampclan1039.test.ts`
also walks each contract on the retail data, from an empty journal to its end, through the game's
own dialogue filters.

A vampire clan has no faction to join. A member is a character whose `PCVampire` is 1 and whose
`VampClan` is the clan's.

Tribunal has no joinable faction. The Tribunal and Bloodmoon main quests (s712 to s729, OT3-646)
are outside the Phase 1 exit.

## The quest matrix's Phase 1 set

Every matrix run up to now (and the running chain16, `~/opentes3-work/chain16.sh` step 6) used
`QUEST_FILTER='^(a1_|a2_|b[1-8]_|c3_|fg_|ee_)'`, which selects 129 plans. On the retail masters it
leaves out:
- `cx_backpath`, `c2_sunder`, `c0_act_c` and `c0_act_c_expo` from the main quest;
- `b2a_kausi`, `b2b_dutadalk` and `b2c_yenammu` (Ahemmusa side lines: `b[1-8]_` needs the
  underscore right after the digit);
- every faction's first contract except the Fighters Guild's: mg_bcshrooms, tg_diamonds,
  il_widowland, ic1_marshmerrow, tt_compassion, mt_writoran, hr_mudcrabnest, ht_muck, hh_indesp1
  and co_1.

Its `ee_` matches no plan.

Since `7622fac8` (OT3-438, OT3-645), **`QUEST_FILTER=phase1`** names the set (`_qmrun.mjs
NAMED_FILTERS`). It holds the main slice, the whole Fighters Guild line and the ten other first
contracts: 146 plans and 402 steps, about 1.9 h solo and 3.8 h pair by the f8a771dc fit. The same
commit moves `cx_backpath` from the misc slice to the main slice. A checkout older than
`7622fac8` reads `phase1` as a literal regex, so the pinned chain worktree must use the expanded
regex:

```
QUEST_FILTER='^(a\d_|b\d[a-z]?_|c[\dx]_|fg_|mg_bcshrooms$|tg_diamonds$|il_widowland$|ic1_marshmerrow$|tt_compassion$|mt_writoran$|hr_mudcrabnest$|ht_muck$|hh_indesp1$|co_1$)'
```

The last full pair run (f8a771dc) had no leak. Its 15 B blocks were all runner causes, and each
was fixed afterwards:
- 11 dead seams and fg_vas: B waited on A's shared kill (OT3-933, the shared-reset wait);
- a1_6: an NPC walking away (OT3-934, aimAt);
- a2_4_miloprisonsafe: the Hello window opened before the topic was taught (OT3-935, teachBeforeTrip);
- fg_telasero: the escort killed by the dreamers (OT3-936, clearing around the escort).

No pair run has measured these fixes yet. Chain16's quest-matrix step will be the first.

## Gaps

Closed now:
1. **The Blades' first errand (audit gap 7).** Caius's errands after the package had no
   hand-written two-player scenario. **s493** (OT3-1018, `a45b7f81`) plays A1_2 from Caius's
   report to stage 20 for each player apart, on the OT3-511 skeleton.
   `server/test/s493plan.test.ts` pins its nine INFO ids on the retail masters, and that the
   matrix planner answers each stage with the same line.
2. **The matrix's Phase 1 filter.** `phase1` takes in CX_BackPath, C2_Sunder, the B2 side lines
   and the ten first contracts, and drops the dead `ee_` (`7622fac8`).

Already closed before this audit: the prophecies (s492), Hortator and Nerevarine (s490),
Wraithguard by the front path (s491), a Sixth House citadel (s849), Red Mountain end to end
(s963), the East Empire Company (s987), the Fighters Guild by real dialogue (s489), and s660,
which passes again. All of these PASS in 0ed264dd.

Closed between 2026-12-01 and 2026-12-22:
- s493 has run and passes. The Sleepers and Caius's later errands have scenarios of their own, and
  so does the Morrowind East Empire Company (s1147).
- Each vampire clan's first contract has a scenario (OT3-1039), not yet run.
- Finding 435 (OT3-1826): a queue on the player's client could hold a script's one-time event back
  for minutes. Fixed; it needs a bake.
- Finding 436 (OT3-1849): a choice menu left open by a closed page, or by party credit giving a
  friend its stage, was never offered again. It could strand EB_Express at 10, VA_VampCult at 10,
  and the main quest at its first step (Caius, once he has the package). Fixed; it needs a bake, then
  s1725 and s1726.

Left open:
- **Never run:** s1722, s1723 and s1724 (the vampire clans), s1725 and s1726 (the unanswered
  menu), s1650 (Huleeya) and s1400 to s1405 (the Hortator side lines). Until they run, nothing proves a clan's contract for two players.
- **s446 is FLAKY.** On 4af9ae17 B reached the Heart with 40 of 635 health at the first swing and
  died; the second try passed. The log names four blows by Dagoth Ur on B, 284 health in all, and
  nothing for the other 311. The cause is not known. s963 plays the same fight end to end and passes.
- **Sinyaramen speaks once (Aundae, VA_VampChild 70 to 90).** Once he has the potion, every later
  greeting of his ends the talk. A player whose conversation is cut off there cannot finish the
  quest. The retail data does the same, but there the player can load a save.
- **No pair run of the matrix since f8a771dc (2026-11-23),** so the matrix column still rests on it.
- **Seams.** No first contract is played without a hook: the fetched items, the walk between towns
  and some kills are hooks. This is how the scenarios are built, not a product gap.
- **Script classes on.** Only s860 to s865 and s965 run the main quest with classes on. The live
  server has them off.
