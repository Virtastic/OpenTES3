# 473: a friend was handed the ending the writer chose

- **Where:** `server/src/core/quests.ts` (`creditParty`, `otherEnding`), `server/tools/scan-quests.mjs` (`alternativeEndings`),
  `server/src/phase/effectcheck.ts` (`endingGroups`).
- **Never live.** Found while checking the fix of 471 (OT3-1960) on the stages no plan plays. Ship the two together.
- **What:** the old gap rule refused every jump, which by accident also kept a friend from an ending the writer chose. Since 471 a
  friend in step is credited over the stages the writer passed by. In MS_BattleBots1 both stand at 20, one declines the wager (90, an
  ending), and the friend was moved to 90 as well: they could not bet any more. The ending-choice rule (093, 094) did not see it,
  because Ignatius asks one question after another ("a wager?", which robot, how much) and `choices` compares only the answers of one
  question.
- **Fix (OT3-2036):** the scanner lists, per quest, the finishing stages that different answers to one question lead to, followed
  through the questions an answer asks on (`endings`). In step with the writer, a jump past one of them to another is the writer's own ending;
  the friend keeps their stage, is paid as a helper, and is not told to catch up.
- **Tried and dropped:** following nested questions in `choices` itself. It would have made B8_MeetVivec 50 and A2_3_CorprusCure 50 each
  member's own choice, because their speaker asks again after a refusal.
- **How wide:** 21 quests have such groups; in 20 the older rule already holds every stage. The one it changes is MS_BattleBots1.
- **Proof:** `questcredit.test.ts` "finding 473" (fails on 471 alone), `questscan.test.ts` "finding 473" (fixture),
  `questaudit-mq.test.ts` (the retail list). By reading and test, not run; no scenario. Peer rebuild (tables + server).
