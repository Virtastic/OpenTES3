# Audit Phase 1 coverage: the main quest and each faction's first contract, for two players

Date: 2026-11-30. Head: OpenTES3 `73ca34a1`, plus the two commits that close the gaps below.
Ticket: OT3-438. Module: "Full-game audit 2026-11-12: Morrowind as an MMO".

The whole game (every faction's whole line, both expansions, the side quests and the systems) is
mapped in docs/FULLGAME-COVERAGE.md (OT3-1030).

The audit's Phase 1 exit asks that **the main-quest kill gates (OT3-438) and the first contract of
each faction pass for two players**. This map names, for every main-quest stage group and every
joinable faction, the scenario(s) that prove it with two players, and the last result of each.

Sources:
- Scenarios: `wasm-build/mp-scenarios/` (`JOURNEY.md`, `QUESTBOT.md`, the `s*.mjs` headers).
- Last full sweep: `~/opentes3-work/logs/sweep-0ed264dd.out` (2026-11-30, head `0ed264dd`, 52
  commits before `73ca34a1`; 2 lanes, retry on; 344 passed, 8 failed). Every scenario below that
  ran in it PASSED, and none was FLAKY.
- Quest matrix (s710, OT3-645): `qm-pair-f8a771dc.out` (the last full pair run, 2026-11-23, 129
  plans), `qm-solo-f8a771dc.out` (the last full solo run), and the partial solo runs
  `qm-solo-8fcd3763.out` (63 rows) and `qm-solo-64a381c7.out` (68 rows).
- Playtests: `playtest*-*.out` (s995). s996 has not run yet.

How to read the verdicts:
- **PASS** means the scenario passed in sweep 0ed264dd.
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
| Arrival and the tutorial | chargen | s590 (two new players at once, on the game's own scripts); s821 (a finished character leaves the census office) | PASS, PASS | not in the matrix |
| Caius: the package and the Blades | A1_1_FindSpymaster | s444 (the package by real clicks, two stages, the Blades "yes"); s996 (party playtest) | s444 PASS; s996 never | a1_1: seams / seams |
| **Caius's errands, the Blades' first contract** | A1_2 to A1_11, A1_V | **s493** (new, OT3-1018: A1_2 Antabolis Informant to 20 by real dialogue, for each player apart); s996 (A1_2 5 in a party) | never, never | 10 rows, all A seams; B seams 9, blocked 1 (a1_6 B@5: OT3-934, a runner fix since) |
| The Sleepers | A1_Sleepers_*, A1_SleepersAwake, A1_Dreams | matrix only | n/a | 17 rows A seams; B blocked 1 (a1_sleepers_neldris B@1: OT3-933, the shared-reset wait, fixed since) |
| Caius's orders: Dagoth Gares | A2_2_6thHouse | s594 (Caius's real "Orders" enable Gares for that character only); s445 (Gares OnDeath at stages 0 and 5: Corprus and 50 for the killer only); s835 (a gated enable for a returning character) | PASS, PASS, PASS | seams / seams |
| The Nerevarine prophecies | A2_1 (Urshilaku), A2_3 (the Corprus cure), A2_4 (Milo), A2_6 (Moon-and-Star) | s492 (OT3-855: Sul-Matuul, Nibani, Divayth Fyr's cure, the Incarnate, two players a stage apart) | PASS | 18 rows A seams; B blocked 2 (a2_1_kurapli_zallay B@50: OT3-933; a2_4_miloprisonsafe B@100: OT3-935), both runner causes fixed since |
| Hortator and Nerevarine | B1 to B8 | s490 (OT3-854: the Urshilaku naming, a House each, Dram Bero's vote, Great House exclusivity) | PASS | 48 rows; A blocked 1 (b6_omanihort A@50: the character killed in Dren's villa, OT3-909, toughen ladder since); B blocked 1 (b3_zainabbride B@20, OT3-933) |
| Wraithguard, front path | B8_MeetVivec | s491 (OT3-852: Vivec gives it to A only; B, without the facts, gets "uninvited") | PASS | b8_meetvivec: seams / seams |
| Wraithguard, back path | CX_BackPath | s660 (OT3-644: the private kill of Vivec, Wraithguard as corpse loot, Yagrum); s933 (Vivec's dialogue lock, two talkers) | PASS, PASS | **not in the old filter**; phase1 adds it (below) |
| The Sixth House citadels | C2_Sunder; Dagoth Vemyn, Odrosal | s849 (OT3-849: Vemyn killed by A with B's blow, Sunder looted by both credited players); s964 (an ash vampire weakens only its killer's Dagoth Ur) | PASS, PASS | **c2_sunder not in the old filter**; phase1 adds it |
| Red Mountain | C3_DestroyDagoth | s446 (A, then B, destroy the Heart, both reach 20); s963 (OT3-850: Dagoth Ur fought to his death for A with B present, EndGame per character); s860 and s965 (the same with script classes on); s429 (one quest item for two characters) | all PASS | c3: seams / seams |

OT3-438's own two scenarios are **s445** (the Gares kill gate) and **s446** (the Heart in turn).
Both PASS in 0ed264dd, as they did in c2ab0bde and 75690b46 before it.

## Factions: join plus first contract

| Faction | First contract | Two-player proof | Last result | Matrix |
|---|---|---|---|---|
| Fighters Guild | FG_RatHunt (Eydis Fire-Eye) | s489 (OT3-853, real dialogue and the rats killed with real swings); s436 (hooks); s995 (party playtest); also s770 (the guild stash) and s841 (faction chat) | s489 PASS, s436 PASS, s995 PASS on f04bb9d2 (2 of the 5 playtest runs passed) | fg_rathunt: A seams, B blocked@100 (OT3-933: B waited on A's rats, fixed since). The whole fg_ line is in the filter |
| Mages Guild | MG_BCShrooms (Ajira) | s480; s995 and s996 (party) | PASS; s995 PASS; s996 never | **not in the old filter** |
| Thieves Guild | TG_Diamonds (Habasi) | s481; also s460 and s810 (TG_SS_GreedySlaver) | PASS, PASS, PASS | not in the old filter |
| Imperial Legion | IL_WidowLand (Darius) | s482 | PASS | not in the old filter |
| Imperial Cult | IC1_marshmerrow (Synnolian Tunifus) | s483; also s977 (a personal day counter) | PASS, PASS | not in the old filter |
| Tribunal Temple | TT_Compassion (Tuls Valen) | s484 | PASS | not in the old filter |
| Morag Tong | MT_WritOran (Eno Hlaalu) | s485; also s430 (a writ kill with a bystander) | PASS, PASS | not in the old filter |
| House Hlaalu | HH_IndEsp1 (Nileno Dorvayn) | s488; s457 (one member, one outsider); s635 (strongholds per character) | PASS, PASS, PASS | not in the old filter |
| House Redoran | HR_MudcrabNest (Neminda) | s486 | PASS | not in the old filter |
| House Telvanni | HT_Muck (Raven Omayn) | s487 | PASS | not in the old filter |
| Blades | A1_2_AntabolisInformant (Caius) | **s493** (new); s444 (the join) | never; s444 PASS | a1_*: see the main quest |
| East Empire Company (Bloodmoon) | CO_1 (Carnius Magius) | s987 (OT3-851; the hand-in moves ColonyState for its player only) | PASS | **not in the old filter** (it read `ee_`, which matches no plan; the Company's ids are `co_*`) |
| Ashlanders (Urshilaku, honorary) | A2_1 and B1 | s492 and s490 | PASS, PASS | in the main quest's rows |
| Skaal (Bloodmoon, honorary) | BM_Stones, BM_Trial | s721, s722 and s729 (OT3-646, outside Phase 1) | PASS in 0ed264dd | the bloodmoon slice |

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

Left open:
- **s493 has never run.** It touches no engine or peer code, so the next sweep on any TEST_HOOKS
  bake can run it: `SCENARIOS="s493"`.
- **No pair run of the matrix since the OT3-933 to OT3-936 runner fixes.** Run chain16's matrix
  step with the phase1 regex above. Until then, the B column of the main-quest and Fighters Guild
  rows rests on f8a771dc.
- **s996 (the main-quest party playtest) has never run.** s995 passed 2 of its 5 runs, the last
  on f04bb9d2. Both are sessions, not gates.
- **Seams.** No first contract is played without a hook: the fetched items, the walk between
  towns and some kills are hooks. Every matrix row reads seams, and none reads played. This is
  how the scenarios are built, not a product gap. Turning seams into play needs a pathing bot and
  item pickup in the quest bot.
- **Script classes on.** Only s860 to s865 and s965 run the main quest with classes on. The
  faction contracts and the matrix have run with classes off only. That is Phase 3 (OT3-339).
- The Sleepers (A1_Sleepers_*) and Caius's later errands (A1_3 to A1_11) are proven by the
  matrix rows only. They have no hand-written scenario, by choice: they are dialogue-and-item
  errands of the same shape as s493.
