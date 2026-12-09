# 230: a Dead-gated dialogue Choice's targets were open-world mobs (HR_GuardGuarHerds' bandits)

- **Where:** `server/tools/scan-quests.mjs` story-kills (OT3-164), read by `worldstate.ts` (OT3-270 death delays). Plane OT3-1712.
- **What:** House Redoran's second contract (Neminda, "trouble with bandits"). Drulene Falen's reward INFO
  needs `Dead bandit_scarred_de_hrggh >= 1` and `Dead bandit_scruffy_de_hrggh >= 1`, but its result sets
  no stage: it offers `Choice "Accept some Hackle-lo." 1 "No thanks." 2`, and both answers write
  `Journal HR_GuardGuarHerds 50`. The scanner credited a Dead filter only on an INFO that writes a stage
  itself, so the two bandits were not quest kill targets. Their death took the open-world rule: one
  shared death, back after 72 game hours (sooner with traffic).
- **How to reproduce:** A and B both at HR_GuardGuarHerds 20. A kills both bandits in Telvayn Ancestral
  Tomb. B arrives to two corpses; B's own Dead tally is 0, so Drulene never pays B until the bodies
  stand again (hours of real time), and then only if B goes back and kills them.
- **Who:** any friend who comes second to a contract whose reward is a Dead-gated question. Retail has
  30+ such actors (Huleeya's racists for a1_7 18, Dagoth Tanis, mudcrab_hrmudcrabnest 40, the
  ms_warlords targets, Murudius Flaeus, Arvama Rathri for tg_brotherthief, ...).
- **Severity:** medium (a quest blocked for hours, no data loss).
- **Root cause:** the INFO source of story-kills read `stagesSet` of the Dead-gated INFO only.
- **Fix:** `choiceAnswerStages(dial, info)`: a Dead-gated question reaches the stages its answers write
  (same topic, same speaker, filtered `Choice == v` for one of its values). Those targets are story
  kills: a shared death resets in 2 h and the killer keeps their own `dead` fact.
- **Proof:** `server/test/questscan.test.ts` "a Dead-gated Choice reaches its answers' stages" (fails
  before). Retail tables rebuilt: both hrggh bandits now list `hr_guardguarherds:50`; phase refs
  unchanged (2416). Needs a peer rebuild (phase tables); unswept.
- **Known width:** a big topic (greeting 5) whose same speaker answers many quests with the same choice
  value over-attributes (ancestor_guardian_heler gains every IC15-19 stage). The cost is only the 2 h
  reset instead of 72 h for those actors.

## Follow-up (OT3-1712, tightened)

The first cut credited every answer of the topic with the question's Choice values. In `greeting 5`
that made Kaye's `ancestor_guardian_heler` (IC16) and `thelsa dral` (IC17) pick up every IC15-IC19
stage. `choiceAnswerStages` now credits only answers of the question's own quests (its Journal
filters and its own stage writes): an answer filtered on one of them gives all its stages, any other
gives only its stages of those quests; a question with no quest of its own keeps every answer.
Retail, against the tables before finding 230: 26 newly credited actors (230's first cut: 29).
Dropped: IC15/16/17/18/19 cross-credit on heler and thelsa dral, and Huleeya's three thugs
(a1_7huleeyainformant 18: the un-gated question reaches the same stage, so the kill is not needed).
HR_GuardGuarHerds' two bandits stay credited. Test: questscan "credits only its own quest's answers".
