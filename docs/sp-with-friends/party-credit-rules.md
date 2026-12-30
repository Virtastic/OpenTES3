# Party credit: every rule in one table (OT3-1063, consolidation audit, finding 112)

`server/src/core/quests.ts` `creditParty`: when a player writes a quest stage, each eligible party member
(online, near: same or visible cell, at the keyboard; `creditEligible`) who is ON that quest and behind it is
moved to the stage, unless a rule below refuses. Every refusal pays the helper reward (OT3-91) instead. A member
not on the quest (journal undefined) is never credited, so credit never STARTS a quest for anyone.
A member whose page is away (a reload, a crash, a lost line) counts by the place and the hour they left; the step waits until they are back
([1560](1560-the-friend-whose-page-reloads.md)).

The one idea behind the table: a member is moved when they missed nothing the writer did, and never past a step
that only they can take. Rules 4 to 9 say which steps are a member's own (`ownStage`, and the running day timer).
Rules 10 to 12 say what counts as missed.

Counts: the scanner on Morrowind + Tribunal + Bloodmoon, read through `buildEffectTables` (the server's own reader),
2026-12-22, 758 quests, 919 finishing stages. `questcredit.test.ts` "the rules table names every refusal in the code's
order" keeps the Log column and the order true.

## Refusals, in the order creditParty checks them

| # | Rule | Log (`quest.party_credit_…`) | Finding / ticket | Refuses | Retail stages |
|---|---|---|---|---|---|
| 1 | Unreal stage | `unreal` | OT3-660 | a stage the content has not got (credit to nobody) | 45 script-set stages with no journal record are real (`unlisted`) |
| 2 | Not behind | - | OT3-90/91 | member not on the quest, at the stage or past it | - |
| 3 | Ending to ending | `choice` | 093, 094 | member already finished on one ending, stage is another ending; not when the scanner's `chains` say the first goes on to the second (BM_WolfGiver 110 -> 120) | 919 finishing, 146 chain links |
| 4 | Ending choice, other answer, a death | `choice` | 093, 094, 505 | a finishing stage that is a choice (different story-global values, or an answer of a dialogue Choice), or that needs somebody dead whom a lower ending does not (TT_CuringTouch 200: the patient died in the writer's world); member on one answer of a Choice group, stage is another answer | 192, 69 of them listed by a death; 136 quests with groups |
| 5 | The other side | `side` | 1272, 1854 | a stage every line of which is said to one side of a choice only (Raven Rock, `ColonySide`: CO_10 110 is Carnius's), to a member who is not on that side | 44 |
| 6 | Dream | `dream` | 108 | a stage written only by a sleep (GetPCSleep) script | 8 |
| 7 | Body state | `body` | 110 | a stage written only behind the writer's own PCVampire/PCWerewolf | 58 |
| 8 | Journey, vow, own engine | `journey` | 111, 501, 467, 1287, 2588 | a stage every writer of which moves the player; a vow the greeting of any NPC breaks (TT_SanctusShrine 20); one that starts a quest script credit cannot start for the friend (KarrodMovement) or waits on a local the writer's answer set (CO_Estate 40); one after which the rest is only said in the same talk (VA_VampChild 70); a cue for a scene only the player's own game plays (MS_Performers 30) | 24 |
| 8a | The writer went wrong, or said no | `slip` | 1851, 1857, 2294, 2300, 2301, 2586 | a stage that says so without a death or another answer: the vow broken (TT_SanctusShrine 70), Azura's wager disturbed (DA_Azura 25), seen by Jeanne (EB_Bone 50), the goblet called stolen (TG_SS_ChurchPolice 60); one lie (MG_SpyCatch 110); Vivec on Dagoth Ur before Wraithguard (B8_MeetVivec 55); and a refusal where the question is not put again (MV_RichPilgrim 30). Two lists picked by hand (`SLIP_STAGES`, `REFUSED_STAGES`). No step: rules 11 and 13 pass over it | 45 |
| 8b | Whose crime a writ was | `crime` | 2371 | the stage of a Morag Tong writ for a kill nobody saw (85, 90), to a member at the stage for a kill somebody saw (75, 80), or below it with a crime the simulator has just reported: a guard takes the writ at 80 or 100 only | 16 writs |
| 9 | Differing reward | `pick` | 504 | a stage whose lines, of those a member can hear, give different items or spells, by answer or by character (IC29_Crusher 50, IC2_Muck 15) | 65 |
| 10 | Own day timer | `clock` | 468, 1290 | a stage only a timer (days or seconds) writes, to a member whose character runs that timer; an ending an NPC's script writes at an hour (BM_BearHunt1 105), to anybody | 29 |
| 11 | Crossing an own stage (rule 'any') | `crosses_own` | 112 (OT3-1569) | a jump over a stage rules 4 and 6 to 9 keep the member's own | the stages after those |
| 12 | Jump to the writer's own ending | `choice` | 473 | a member in step, when the jump passes a finishing stage that another answer of the same speaker leads to (MS_BattleBots1: 90 for a friend still at 20); paid as a helper, not told to catch up | 21 quests; only MS_BattleBots1 is not already held by rule 4 |
| 12a | Another road of the quest | `road` | 1856, 2372 | a stage nothing in the game leads to from where the member stands, and that closes something their own road still leads to (MS_Hannat 110, dead on the way, for a friend at 60 who brought Hannat home), or, for a member who has finished, at which somebody throws them out (CO_1 300, CO_9 100); not when the writer stood where they stand, nor for a member who went wrong (`SLIP_STAGES`), nor where the writer's road killed the one person the member's needs (CO_12 100, MV_FakeSlave 55) | 39 quests have such pairs (`roads`) |
| 12b | A stage for the other sex | `sex` | 2292 | every line that goes on from the stage asks for a woman (or for a man) and the member is not one; a member whose look is not known yet is credited as before | MV_VictimRomance 100 |
| 12c | A step that shuts another quest | `held` | 1604 | with `[rules] partyHoldSteps` (off by default): BM_Draugr 100 and BM_CursedCaptain 40, to a member who has yet to do the quest each of them shuts (BM_CariusGone, BM_SadSeer) | the 2 stages |
| 13 | Gap (rule 'adjacent', the default) | `gap` | OT3-278, OT3-1463, 471, 503 | see below | - |

**Rule 12, the gap.** It is measured from where the WRITER stood, not off the stage list (471):

| Member | Refused when a stage lies between that is |
|---|---|
| at the writer's previous stage, or past it | the member's own (rules 4 and 6 to 9) |
| behind the writer's previous stage | any stage |
| anywhere, and the writer never had the quest | any stage: such a writer proves nothing about the steps between |

Never "between": the other arm of the same if/else (OT3-1463, 63 pairs), and a stage nothing in the game writes
(503, `unwritten`, 213 in 136 quests). Only a gap tells the member to catch up; every other refusal is silent.

## Pass-ons, applied only when the stage IS credited

| Rule | Finding / ticket | Hands on | Retail stages |
|---|---|---|---|
| Journal + dated log entry | OT3-90, 100 | the stage, on the member's own calendar | all |
| Open menu | 436 | the choice menu the stage's line opened, for the member to answer (`creditMenu`) | not counted |
| Topics | 085, 470 | the topics the stage's line adds, the topic it stands under and the topics its text links (as the engine teaches whoever reads it) | 2637 |
| Story globals | 087, 465, 1271 | set/add of story globals (never time, client, body or world globals); a count once per writer (ledger `creditedItems`); a global the line only asks for is raised to the writer's (`need`) | 122, 12 with `need` |
| Faction standing | 086, 1801, 1855, 2370 | reputation and PCRaiseRank by the lines a member can hear, also to a member who is thrown out (who stays out); a rank to members only, capped at the last | 387 |
| The speaker's liking | 2686 | the least any line of the stage that a member can hear adds to what its speaker thinks of the player (`ModDisposition`, only a rise, only the speaker's own), once per line; not where the member still has their own hand-in | 467 |
| The reporter's own thanks | 2744 | where lines of a stage give different standing: the least of the lines the reporter can have said and the member could have heard (`thanks`), members only, never a rank the line would refuse | 4, two of them each one's own since 2684 |
| What factions think of the Nerevarine | 2745 | ModFactionReaction by the lines a member can hear (their House's own, else those for anybody), the least change, once (ledger `creditedItems`); not where a script writes the stage too (`views`) | 3, one of them handed on (B8_MeetVivec 50) |
| The price off their head | 2374 | the bounty, where every line a member can hear sets it to 0 (`SetPCCrimeLevel 0`) | 8 |
| Faction join | 088 | PCJoinFaction (never a faction that expelled them; a rank is kept) | 6 |
| Items | 095, 096, 098, 504 | what every line a member can hear gives (never gold), once per line and item (ledger `creditedItems`), never lost on a drop | 438 |
| What the line lays into a chest | 2589 | the same thing in the member's own chest (`stageReached`, 'credit'); never what it puts into a person's pack | 2 |
| Own hand-in | 1620 | where the line stays open to whoever still holds what it takes (`handIn`), a member who holds it is credited with the stage and not with its items or speaker locals: their own hand-in pays | 3 |
| Spells | 109, 504 | what every line a member can hear adds or removes (no diseases: Corprus cure) | 12 |
| Speaker locals | 096 | the speaker local that stops the item line replaying | 13 |
| Driver scripts | 097, 466 | StartScript of quest drivers (All_Hortator, stronghold timers) and of scripts that also order named NPCs about (ColonyTimer) | 75 |

## Interactions audited (pass 38)

- **A skipped stage's rewards** (items, standing, globals, topics, spells, scripts) are NOT handed. Right: the
  member plays that line themselves later and the engine gives them natively. Handing them early would double them.
- **A later stage after a skipped one.** Under 'adjacent' (default, both example configs) rule 13 refuses it (the
  skipped stage is in the gap), unless the writer passed that stage by too (471). Under 'any' it was copied over: **finding 112**, fixed by rule 11.
- **Chains (094) across a skipped stage.** Rule 3 only decides ending-to-ending; each stage is still checked by
  rules 4 to 12 on its own, so a chain never carries a member over a dream, body or journey stage.
- **One line writing several stages where only some are skipped.** 12 writers in retail write a skipped and a
  credited stage. Checked by hand: Hlaalu Hortator (B6_CurioHort 50/60/65 + B6_HlaaluHort 50: HlaaluHort is set
  only by these lines, so a member never has it undefined-then-credited; Curio's own stages are rule 9, so the
  member earns his vote, and the belt, themselves), the Ashkhan's gift lines (B4_KillWarLovers 40-43 + B4_Heartfire/Robe/WarAxe:
  those quests start only on that line, and the answers stay open to the member), MV_DeadTaxman 46/48 (one line,
  46 and 48 in sequence), the scripts vampiremolag and edras_oril (different branches, not one act). No strand.
- **A skipped stage that is an alternative arm** (MS_VampireCure 30/50, BM_Ceremony2 10/100): both arms of
  each pair are skipped, or the jump is the writer's own other arm (OT3-1463). No hole.
- **One line writing a differing reward (rule 9) and another stage** (10 lines, checked by hand 2026-12-22). Same
  quest (HT_DwemerLaw 100 + 130, B7_TelvanniHort 50 + 70, MV_SlaveMule 103 + 108): the writer is ahead after the
  first, so the member is refused the second too. Baladas's reward set (HT_ChroniclesNchuleft 100 + HT_DwemerLaw 120):
  credited through the second, and the speaker local of 096 keeps their own hand-in from giving it twice. The other
  quests start on that line, so nobody is credited. No strand, no double.
