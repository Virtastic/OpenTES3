# 472: a friend beside the bet on Ignatius's robots could never settle their own

- **Where:** `server/src/core/killeffects.ts` (`soloOf`, `owns`), `server/tools/scan-quests.mjs` (`ownDeaths`),
  `server/src/phase/effectcheck.ts` (`ownDeaths`).
- **Who:** a party member who stood in Ignatius Flaccus's house while someone else in the party bet, and who later plays
  MS_BattleBots1 themselves. Alone, or as a stranger: not affected (a stranger is a bystander since finding 054; see the limit below).
- **What:** Ignatius's own script reads GetDeadCount of his two robots, once, into `BotDead` and `WinLose`, and his payout lines
  (70, 80) filter on `WinLose`. The fight is between two actors, ordered by the better's script, and finding 054 gives its
  deaths to the orderer **and the party**. So the friend held the count and the `dead` facts before they ever bet. Their
  `BotDead` was already set; when they bet, `FightStart` went to 1 and nothing could move it on. His first greeting is then a goodbye,
  the quest stands at 20 with the bet lost, and MS_BattleBots2 (it asks for 60) never opens.
- **Severity:** medium (two side quests of one character; for good).
- **Fix (OT3-2003):** the scanner lists, per quest, the actors whose deaths a speaker's own script counts into a local the
  speaker's journal lines filter on, unless a stage itself needs that death (story-kills.json). A death of such an actor in a
  fight a script ordered belongs to whoever ordered it, each of them if two bet. The friend gets 70 or 80 by party credit (finding 471 lets
  them, from 20). A robot a human fought is shared as every kill is (MS_BattleBots2).
- **How wide:** a scan of the retail files finds Ignatius's eight robots and nothing else.
- **Limit, not measured:** the order is remembered for two minutes (`ORDER_MS`). By the robots' health, damage and hit chance their
  fight takes roughly 70 to 120 s. Finding 1478 keeps the memory fresh for as long as the one who ordered the fight stands by.
- **Not repaired:** a character already stuck this way stays stuck.
- **Proof:** `killeffects.test.ts` "finding 472" (fails without the fix), `questscan.test.ts` "finding 472" (fixture, with a
  look-alike that must not match), `questaudit-mq.test.ts` (the exact retail list). Found by reading; not seen in a run, no scenario.
  Peer rebuild (tables + server).
