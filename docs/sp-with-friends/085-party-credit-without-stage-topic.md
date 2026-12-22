# 085: A party member credited a quest stage did not get the topic that stage's dialogue adds

- **Where:** `server/src/core/quests.ts` (`creditParty`), `server/tools/scan-quests.mjs` (`parseScript` `topics`,
  phase-quests.json `topics`), `server/src/phase/effectcheck.ts` (`stageTopics`), `server/src/server.ts`.
- **What vanilla assumes:** one player, who hears every dialogue that writes their journal. A result script that
  writes `Journal EB_Express 20` also runs `AddTopic "delivery for Llaalam Dredil"`, and the topic is how the
  next NPC is talked to.
- **What happened in multiplayer:** party credit (OT3-90) copies the stage into a co-present member's journal,
  but the AddTopic ran only on the talker's engine. Topics are per character and never relayed (OT3-51), so the
  member's journal pointed at Llaalam Dredil, who had no topic to offer. The retail scan finds 74 stages with
  such a same-block AddTopic (EB_Express 20, MV_BountyHunter 80/90/100, MV_InnocentAshlanders 100-110,
  DA_Boethiah 60, MS_ScrollSales 30, ...); 12 of those topics appear in no dialogue text, so the member could
  never pick them up by talking.
- **Lead checked (b):** a friend never gets topics or journal lines from dialogue they did not take part in other
  than through party credit: dialogue runs on the talker's client, `TopicsLearned` and `topicLog` land on the
  talker's doc only, and the server sends no topics live. Party credit is the only path, and it now carries the
  stage's own topics, nothing more.
- **How to reproduce:** two players in a party, both at EB_Express 10; A takes the delivery from Dalam Gavyn
  (stage 20). B's journal is at 20; B talks to Llaalam Dredil: no "delivery for Llaalam Dredil".
- **Severity:** medium (a credited member is stuck on the quest until they replay the dialogue, which the
  speaker may no longer offer).
- **Fix (unbaked; OT3-1528):** the scanner lists, per stage, the topics an AddTopic in the same block as the
  stage's Journal adds; creditParty adds them to the member's doc topics and sends `TopicsLearned` (the client's
  existing `MP_TopicsLearned` applier, which records them in its baseline so nothing echoes back).
- **Proof:** `server/test/questcredit.test.ts` "party credit hands on the topics..." (fails on the old code);
  the retail scan gives `eb_express.topics = {"20": ["delivery for llaalam dredil"]}`.
- **Needs:** a peer (tier2) rebuild (the tables are rebuilt at image build). No engine rebake.
