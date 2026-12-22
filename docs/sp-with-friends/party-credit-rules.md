# Party credit: every rule in one table (OT3-1063, consolidation audit, finding 112)

`server/src/core/quests.ts` `creditParty`: when a player writes a quest stage, each eligible party member
(online, near: same or visible cell, at the keyboard; `creditEligible`) who is ON that quest and behind it is
moved to the stage, unless a rule below refuses. Every refusal pays the helper reward (OT3-91) instead. A member
not on the quest (journal undefined) is never credited, so credit never STARTS a quest for anyone.

Counts: `node tools/scan-quests.mjs --data-dir play/mwdata` (Morrowind + Tribunal + Bloodmoon), read through
`buildEffectTables` (the server's own reader), 2026-12-04, 759 quests, 919 finishing stages.

## Refusals, in the order creditParty checks them

| # | Rule | Finding / ticket | Refuses | Retail stages |
|---|---|---|---|---|
| 1 | Unreal stage | OT3-660 | a stage the content has not got (credit to nobody) | 45 script-set stages with no journal record are real (`unlisted`) |
| 2 | Not behind | OT3-90/91 | member at or past the stage | - |
| 3 | Ending to ending | 093, 094 | member already finished on one ending, stage is another ending; not when the scanner's `chains` say the first ending goes on to the second (BM_WolfGiver 110 -> 120) | 919 finishing, 146 chain links |
| 4 | Ending choice | 093, 094 | a finishing stage that is a choice (different story-global values, or an answer of a dialogue Choice) | 124 |
| 5 | Choice between | 094 | member on one answer of a Choice group, stage is another answer | 136 quests, 407 stages in groups |
| 5b | Another answer's ending | **473** | to a member in step with the writer (471): a jump past one ending to the ending a different answer leads to, nested questions included (MS_BattleBots1 20 -> 90 past 60) | 21 quests listed, 20 of them already held by rule 4 |
| 6 | Dream | 108 | a stage written only by a sleep (GetPCSleep) script | 6 |
| 7 | Body state | 110 | a stage written only behind the writer's own PCVampire/PCWerewolf | 58 |
| 8 | Journey | 111, 501 | a stage every writer of which moves the player (PositionCell, directly or by StartScript); a vow that the greeting of any NPC breaks (TT_SanctusShrine 20) | 10 |
| 8b | Own engine | **467** | a stage every writer of which starts a quest script credit cannot start for the friend (KarrodMovement), or one waiting on a local the writer's answer set (CO_Estate 40); in the same `journey` list | 14 |
| 8c | Own day timer | **468** | a stage only a day timer writes, to a member whose character runs that timer | 27 |
| 9 | Crossing an own stage (rule 'any') | **112** (OT3-1569) | a jump over a stage rules 4, 6, 7 or 8 keep the member's own | the stages after those 198 |
| 10 | Gap (rule 'adjacent', the default) | OT3-278, OT3-1463, **471**, **503** | member at the writer's previous stage or past it: only a stage between that rules 4, 6, 7 or 8 keep their own. Member behind it, or a writer who never had the quest: any stage between. Never "between": the other arm of the same if/else, and a stage nothing in the game writes (`unwritten`) | 63 alternative pairs, 213 unwritten |

## Pass-ons, applied only when the stage IS credited

| Rule | Finding / ticket | Hands on | Retail stages |
|---|---|---|---|
| Journal + dated log entry | OT3-90, 100 | the stage, on the member's own calendar | all |
| Topics | 085, 470 | the topics the stage's line adds, the topic it stands under and the topics its text links (as the engine teaches whoever reads it) | 2637 |
| Story globals | 087, 465 | set/add of story globals (never time, client, body or world globals); a count once per writer (ledger `creditedItems`) | 122 |
| Faction standing | 086 | reputation and PCRaiseRank, members in good standing only, capped at the last rank | 385 |
| Faction join | 088 | PCJoinFaction (never a faction that expelled them; a rank is kept) | 6 |
| Items | 095, 096, 098 | the line's AddItem, once per line and item (ledger `creditedItems`), never lost on a drop | 435 |
| Spells | 109 | AddSpell/RemoveSpell (no diseases: Corprus cure) | 10 |
| Speaker locals | 096 | the speaker local that stops the item line replaying | 4 |
| Driver scripts | 097, 466 | StartScript of quest drivers (All_Hortator, stronghold timers) and of scripts that also order named NPCs about (ColonyTimer) | 75 |

## Interactions audited (pass 38)

- **A skipped stage's rewards** (items, standing, globals, topics, spells, scripts) are NOT handed. Right: the
  member plays that line themselves later and the engine gives them natively. Handing them early would double them.
- **A later stage after a skipped one.** Under 'adjacent' (default, both example configs) rule 10 refuses it (the
  skipped stage is in the gap), unless the writer passed that stage by too (471). Under 'any' it was copied over: **finding 112**, fixed by rule 9.
- **Chains (094) across a skipped stage.** Rule 3 only decides ending-to-ending; each stage is still checked by
  rules 4-10 on its own, so a chain never carries a member over a dream, body or journey stage.
- **One line writing several stages where only some are skipped.** 12 writers in retail write a skipped and a
  credited stage. Checked by hand: Hlaalu Hortator (B6_CurioHort 50/60/65 + B6_HlaaluHort 50: HlaaluHort is set
  only by these lines, so a member never has it undefined-then-credited; once every councilor is at 50 Curio's
  "all agree" line gives the belt), the Ashkhan's gift lines (B4_KillWarLovers 40-43 + B4_Heartfire/Robe/WarAxe:
  those quests start only on that line, and the answers stay open to the member), MV_DeadTaxman 46/48 (one line,
  46 and 48 in sequence), the scripts vampiremolag and edras_oril (different branches, not one act). No strand.
- **A skipped stage that is an alternative arm** (MS_VampireCure 30/50, BM_Ceremony2 10/100): both arms of
  each pair are skipped, or the jump is the writer's own other arm (OT3-1463). No hole.
