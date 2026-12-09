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
