# First contracts and the main quest to the Sixth House base: two-player coverage

Pass of 2026-12-09 (extra hunter, OT3-1063). Method: the retail scanner tables
(`server/tools/scan-quests.mjs` on Morrowind + Tribunal + Bloodmoon: phase-stages, story-kills,
script-classes, phase-refs, content-table questItems) and the INFO filters/results for each quest,
checked against the per-character paths (`worldstate.ts` take/kill/follow, `phase/fork.ts`).
"Status" is what the scenario exists to prove; whether it last passed is in the sweep logs and
`docs/GATE-EVIDENCE-V2.md`.

| Contract | Quest id | World state it needs | Scenario | Status |
|---|---|---|---|---|
| Fighters Guild: Rat Hunt | fg_rathunt | kill rat_cave_fgrh x n (Dead filter, per-character tally); Drarayne Thelas alive | s489 | covered |
| Mages Guild: Ajira's mushrooms | mg_bcshrooms | ingredients in inventory | s480 | covered |
| Thieves Guild: Diamonds | tg_diamonds | placed item take (per character, OT3-165) | s481 | covered |
| Morag Tong: writ for Feruren Oran | mt_writoran | Enable Feruren Oran, kill him (fork, OnDeath 80/90; findings 196/197) | s485, s1162, s1605 | covered |
| Imperial Cult: Marshmerrow | ic1_marshmerrow | ingredients | s483 | covered |
| Imperial Legion: Widowland | il_widowland | Lugrub gro-Ogdum kill (story-kills 120) | s482 | covered |
| Temple: Compassion | tt_compassion | item delivery | s484 | covered |
| House Redoran: Mudcrab nest | hr_mudcrabnest | nest crabs' kill stage (OT3-511) | s486 | covered |
| House Hlaalu: Inanius indenture | hh_indesp1 | dialogue / item | s488 | covered |
| House Telvanni: Muck | ht_muck | ingredient (RemoveItem) | s487 | covered |
| East Empire Company: first assignment | co_1 | Gidar/Gamin/Sabinus scripts, colony state | s987, s1142 | covered |
| Blades: Caius's package, Hasphat | a1_1_findspymaster, a1_2_antabolisinformant | puzzle box misc_dwrv_ark_cube00 (quest item, per-character take) | s493 | covered (Arkngthand pickup is a seam) |
| Blades trainers | blades_* | dialogue | s1146 | covered |
| MQ: Sharn gra-Muzgob | a1_4_muzgobinformant | skull from Ilunibi corpse | s1100 | covered |
| MQ: Vivec informants, Addhiranirr | a1_v_vivecinformants, a1_6_addhiranirrinformant | dialogue, notes | s1101 | covered |
| MQ: Huleeya | a1_7huleeyainformant | racists (phase refs: fork on a blow, racistsafe SetFight 10), Dead filters on Huleeya's lines, AiFollowCell escort (OT3-530) | s1101 (stage 50 by hook) | s1650 (unrun): A kills Urven Davor and takes the fight branch, B persuades, both escort |
| MQ: Mehra Milo | a1_10_mehramilo | Mehra moved per character | s1102 | covered |
| MQ: Hassour Zainsubani | a1_11_zainsubaniinformant | dialogue, gift | s1103 | covered |
| MQ: the Sleepers, dreams | a1_sleepers_*, a1_dreams | rest-driven, per-character night | s1096, s1107 | covered |
| MQ: Sul-Matuul, Urshilaku trials | a2_1_meetsulmatuul | burial cave items | s492, s1105 | covered |
| MQ: Sixth House base (Ilunibi) | a2_2_6thhouse | Dagoth Gares kill (corprusonpc, story-kills 50) | s445, s492, s594 | covered |
| MQ: Caius's supplies | a2_1_supplies, a2_1_supplies2 | AddItem only | none | uncovered (no world state; low value) |

## Uncovered

- **a1_7 Huleeya, stages 2-20** (racists persuaded or killed, then the escort to Jobasha's).
  Paths checked in code: the three racists are phase refs (racistsafe), so a blow forks them
  (`forkForCombat` -> `storyRelevant` -> `isPhaseRef`) and a kill is the killer's fact; a friend
  keeps living racists and a 0 Dead tally, so the friend's persuasion route stays open. The escort
  is the follower claim of OT3-530. No defect found; a two-player scenario would prove it.
- **a2_1_supplies / supplies2**: AddItem rewards only, no shared state.

No findings were filed in the first-contract pass. The Huleeya gap now has a scenario: s1650 (unrun).

## Second contracts (pass 2, 2026-12-09)

Same method, one step deeper: each giver's second contract, its INFO results and scripts, checked
against phase-refs (per-character ref effects, invDelta), story-kills (per-character kill, 2 h
reset) and the OT3-270 death rules.

| Contract | Quest id | Shared world state | Per-character path | Verdict |
|---|---|---|---|---|
| Fighters Guild (Eydis): Egg Poachers | fg_egg_poachers | kill Sevilo Othan, Daynila Valas (Dead filter on the reward) | story-kills (100) | ok |
| Mages Guild (Ajira): the flowers | (ingredients) | none | inventory | ok |
| Thieves Guild (Habasi): Free New-Shoes Bragor | tg_brotherbragor | Bragor RemoveItem exquisite_shoes_01 (70), `"New_Shoes Bragor"->Disable` (100); Shadbak dead (110) | phase ref (disable, removeitem), Shadbak story-kills | ok |
| House Redoran (Neminda): Guard the guar herds | hr_guardguarherds | kill the two hrggh bandits; reward is a Dead-gated **Choice** | was: none (open-world mobs, 72 h) | **finding 230**, fixed OT3-1712 |
| House Hlaalu (Nileno): Rolasa Oren's guar hides | hh_indesp2 | persuade or intimidate Rolasa; dead Rolasa -> 110 | dialogue; Rolasa story-kills | ok |
| House Telvanni (Raven Omayn): Black Jinx | ht_blackjinx | Alven Salas RemoveItem Ring_BlackJinx_uniq (50); Raven AddItem (100) | phase refs, invDelta per character | ok |

Finding 230's fix also made 30 other retail targets quest kills (Huleeya's three racists for a1_7 18,
Dagoth Tanis, mudcrab_hrmudcrabnest 40, the ms_warlords bounties, Murudius Flaeus, Arvama Rathri).
No findings were filed in this pass (230-239 unused).

## Second contracts: Legion, Cult, Temple, Morag Tong, East Empire Company (pass of 2026-12-09, part 3)

Same method, on the tables after OT3-1712 (finding 230 tightened). "Second" is read from the
scanner's eligibility (`requires`) chains: Radd Hard-Heart il_scrapmetal -> il_damsel, General
Darius il_widowland -> il_gnisisblight, Synnolian Tunifus ic1_marshmerrow -> ic2_muck, Eno Hlaalu's
first-rank writs after mt_writoran, Carnius Magius co_1 -> co_2 (colonystate 2). The Temple's
second is not a chain (each priest's list is open): Endryn Llethan's and Uvoo Llaren's are listed.

| Contract | Quest id | World state it needs | Scenario | Status |
|---|---|---|---|---|
| Legion: Scrap Metal (Radd's 1st) | il_scrapmetal | RemoveItem scrap metal only | s1410 | covered |
| Legion: Rescue Dandsa (Radd's 2nd) | il_damsel | Dandsa a phase ref (aifollow 50, disable 100); Dead dandsa -> 200 (story-kills) | s1410 | covered |
| Legion: Breeding Netch (Radd's 3rd) | il_giantnetch | netch_betty/bull_ilgn Dead filter -> 100 (story-kills) | none | uncovered (kill pattern proven elsewhere) |
| Legion: Gnisis Eggmine (Darius's 2nd) | il_gnisisblight | kwama queen_gnisis Dead filter -> 200 (story-kills) | s1411 | covered |
| Cult: Gathering Muck | ic2_muck | ingredients; Ogrul's spells AddSpell (stage 15) per character | none | uncovered (no shared state) |
| Temple: Disease Carrier | tt_diseasecarrier | Tanusea Veloth a phase ref with home (teleporttanusea PositionCell to Tel Fyr at 50); Dead filter 110 and OnDeath 40 (story-kills) | none | **seam**: per-phase move + kill; no two-player run |
| Temple: Food and Drink for the Hermit | tt_supplymonk | items; Dead sendus sathis -> 200 (story-kills) | none | uncovered (items + kill pattern) |
| Temple: Shoes of St. Rilms | tt_rilmsshoes | item delivery | none | uncovered (no shared state) |
| Morag Tong: Writ for Toris Saren / Sarayn Sadus | mt_writsaren, mt_writsadus | same writ machinery as Oran (bill_mt_* OnDeath 80/90, Dead filter 100) | s1162, s1163, s1421 | covered |
| East Empire Company: A Blocked Door | co_2 | Hroldar the Strange a phase ref (enable/position 10, OnDeath 60 + hroldar_ring PlaceItem, disable 90); a brawl: HroldarScript reads OnPCHitMe, GetFatigue/GetHealth per blow and ForceGreets at fatigue 150 and 50; colonystate per character | s1220 seams it (CO_2 not played) | **seam, read**: every later blow reaches the copy's OnPCHitMe (peer onHit and client notePcHit); only the first blow's fatigue is unseeded; two-player run still unplayed |

### Open seams (no defect proven in this pass)

- **co_2, Hroldar's brawl.** The one quest in this set whose progress rides on repeated blows to a
  scripted NPC. A two-player run (A brawls, B watches; then B brawls their own Hroldar) is the
  proof; ids s1651-s1659 are reserved for it.
- **tt_diseasecarrier, Tanusea's move.** The PositionCell to Tel Fyr is per phase (phase ref with a
  home); B must still find Tanusea in the Arena Pit until B's own stage 50.

No new findings were filed in this pass (231-239 unused).

### Code read of the two seams (part 4, 2026-12-09)

Both seams were read against the code and the scanner's tables (Morrowind + Tribunal + Bloodmoon);
neither shows a defect, so no finding was filed (231-239 still unused) and no scenario was
written (s1651/s1652 stay reserved for the two-player run).

- **co_2: every blow after the first does reach the copy.** OT3-540 replays only the WITHHELD
  first blow (variants.lua `mp.forkFirstBlow`); every later blow is an ordinary one. After the
  fork the attacker's avatar is tagged with the fork's phase (fork.ts), so its swings meet only
  the variant, and a client-relayed CombatHit is routed to it (combat.ts `variantRouteFor`,
  combat.lua `variants.resolve`). On the peer each lands through `Npc::onHit` with the avatar as
  attacker, which sets `onpchitme` per blow (npc.cpp, `isPlayerOrAvatar`). HroldarScript is
  classed `client` (reads-player): the character's own copy gets `onpchitme` per swing from
  puppet.lua `mp.notePcHit` (OT3-339), and reads GetFatigue from the mirrored `ft` the peer
  streams for the variant (variants.lua stats). The variant is a fresh object, so its locals
  start at 0: `initialized` takes fatiguestart on the first frame at CO_2 40, as vanilla does.
  Two small differences, neither a blocker: the withheld first blow's FATIGUE is not seeded on
  the copy (only hp is), so a bare-handed brawl takes one punch more; and the client copy reads
  the fatigue mirror at the swing, before the peer's verdict arrives, so the 150 and 50
  ForceGreetings can come one blow late. The two-player run (s1651) would measure both.
- **tt_diseasecarrier: B keeps Tanusea in the Arena Pit.** Tanusea (c:466188:0) is a phase ref of
  `vivec, arena pit` with op `move` at tt_diseasecarrier:50. TeleportTanusea is a global script
  started from A's dialogue result, classed `client` (GetPCCell): it runs on A's engine only, and
  its PositionCell, once A leaves Vivec, is captured as A's `moved` fact (capture.ts `move`),
  written for A and whoever shares A's fact (party), never the base world. B's home cell still
  shows the original until B's own stage 50 (relocate.ts: only a character with the fact sees the
  arrival in Tel Fyr). Nothing needs a scenario beyond the existing OT3-271 relocation coverage.

## Two at one desk (pass of 2026-12-25, by reading)

The question of s2423 to s2425 (Fighters, Mages and Thieves Guild), asked of the rest: Temple, Imperial Cult, Legion, Morag Tong, the
three Houses, East Empire Company, and Caius's first orders. For the first two or three contracts of each: two players at the desk at
once, one after the other, of different rank, and one who has finished. Read: every line that writes a stage of these quests with what
it gives and takes, the scripts behind them, and the live release's own tables (40fbfa0f6). Nothing was played for it.

| Desk | Contracts read | Verdict |
|---|---|---|
| Temple (Tuls Valen, Uvoo Llaren, Endryn Llethan) | Compassion, False Incarnate; Supply Monk; Shoes of St. Rilms, Disease Carrier | sound. Tuls Valen's 99 leaves a question open: the friend gets it too and answers for themselves |
| Imperial Cult (Synnolian Tunifus) | Marshmerrow, Muck, Willow Anther | sound. Giving up (`_not`) is a quest of its own and moves nobody else; Ogrul's spell stays each one's own (504) |
| Legion (General Darius, Radd Hard-Heart) | Widowland, Gnisis Eggmine, Madura Seran; Scrap Metal, Dandsa, Netch | sound. What Madura's script gives at 70 (points, `MaduraRescued`) goes with the credit |
| Morag Tong (Eno Hlaalu) | Feruren Oran, Saren, Sadus | sound. The friend credited with 100 gets the Sanguine topics' script as well |
| Hlaalu (Nileno Dorvayn) | Disguise, formulas, Inanius egg mine, guar hides | sound; see below for the egg mine |
| Redoran (Neminda) | Mudcrabs, Courier, Dalobar, Founder's Helm, guar herds | sound. Drulene's leaf (40, 50) is each one's own, so a friend who has not spoken to her does so |
| Telvanni (Raven Omayn, Arara Uvulas) | Muck, Black Jinx; Sload Soap, Silver Dawn | sound |
| East Empire Company (Carnius Magius) | CO_1 to CO_3 | sound; read and played before (s987, s1220, s2035) |
| Caius Cosades | the package, the first orders, Hasphat | sound; see below for the 200 drakes |

- **Rank** plays no part in these lines: they ask for the stage, a thing or a death. It decides only which priest or patron talks at all.
- **One has finished:** they hear their own last line, and the other's contract is untouched. When the one who has finished LEADS, people
  the other must meet can be gone: finding 2270, known.
- **The one thing found, at every desk:** finding 2686, the giver's liking.
- **Seen and left:**
  - Inanius egg mine: whoever betrays Nileno to Avon Oran (200) takes a friend at 10 along. The friend loses nothing: Nileno pays for the
    queen from there too (210), and the next contract is open.
  - Caius gives a beginner 200 drakes with his first word (18). A friend credited with it has the helper's 40 instead, as with every
    payment in gold. They can have their own by reporting before the other asks for orders.
  - Tuls Valen at 99: a friend who asks him anew instead of answering the open question hears the line again and is paid twice (a book, 5
    points). The original does the same to whoever walks away from the question.
- **No new scenario:** no doubt was left that a play would settle. The desks' mechanism itself is what s2423 to s2425 play.
