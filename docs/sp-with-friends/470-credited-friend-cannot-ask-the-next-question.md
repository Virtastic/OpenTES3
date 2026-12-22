# 470: a friend credited a stage could not ask the next question

- **Where:** `server/tools/scan-quests.mjs` (`topicLinks`, `topicsHeard`, phase-quests.json `topics`),
  `server/src/phase/effectcheck.ts` (`stageTopics`). `creditParty` and the client are unchanged.
- **Who:** a party member who did not hold the conversation themselves and then goes on alone (the friend logged out, or
  is elsewhere). Alone, or with the friend doing every step: not affected.
- **What:** the engine teaches a player every topic the **text** of a line links, if the speaker can answer it
  (`DialogueManager::addTopicsFromText`), and the topic a line stands under is known by whoever asked it. Party credit handed on
  only what the line's result adds with `AddTopic` (finding 085). So the friend's journal moved on and the next speaker had
  nothing to offer.
- **How wide:** every plan of the presets main and tribunal (161 plans, 537 steps) was replayed on the retail dialogue with a
  friend, credited everything before, taking over at each step. The takeover could be judged at 267 talk steps; at 28 the
  friend lacked the topic, and at 11 of those no line in the game gives it at that stage any more:
  A1_4_MuzgobInformant 12, A2_1_MeetSulMatuul 42, B2_AhemmusaSafe 15, A2_4_MiloGone 49, TR_KillGoblins 30 and 40, TR_Blade 35,
  50 and 70, MS_ScrollSales 100, MS_Thief 90. Not every one of these stages is needed to finish its quest.
- **Severity:** high (a quest of the Tribunal main line can stop for the friend; no error, no hint).
- **Fix (OT3-1911):** the scanner lists with each stage the topic its line stands under, the topics its text links by the
  engine's own keyword rule, and those of the question before a choice. The server's cap per stage goes from 16 to 64 (the longest
  retail list is 39). After it the same replay leaves two steps, both offered by a greeting the friend gets.
- **Not covered:** a topic linked only by a line that writes no stage. The race, class and faction filters of the
  speaker's answer are not judged: a topic too many is known to the friend, and no speaker lists it without an answer.
- **Proof:** `questscan.test.ts` "finding 470" (fixture), `questaudit-mq.test.ts` "a credited friend knows the topics" (every plan
  of the matrix on the retail files); both fail without the fix. Scenario **s1749** (never run). Peer rebuild (tables + server).
