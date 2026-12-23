# 1851: what one of two friends did wrong was done by both

- **Where:** server `src/core/quests.ts` `creditParty`; tables `phase-quests.json` (`tools/scan-quests.mjs`, new list `slips`).
- **What:** some stages say that the writer went wrong, by a word, a refusal or by being seen. Party credit handed them on like any
  other step. Two friends under the vow of silence: one speaks to somebody (TT_SanctusShrine 70) and the other's vow is broken too,
  even when theirs was already lifted at the shrine (50). They lose the four skill books and the reputation. Azura's wager is lost
  for both when one of them disturbs Rayna Drolan (DA_Azura 25), and no Star can be had after it.
- **The stages:** TT_SanctusShrine 70, DA_Azura 25, DA_Mephala 55 and 57, DA_Mehrunes 25, EB_Express 30, HH_DisguisedArmor 150,
  HH_AshlanderEbony 200, HR_HonorChallenge 200, HT_Monopoly 200, MS_Adulterer 110, CO_6 100, CO_12a 150. Since finding [2294](2294-seen-for-two.md) also
  EB_Bone 50 and 55 and MS_EstateSale 25.
- **How to reproduce:** two party members side by side on the same stage; one of them does the wrong thing.
- **Who:** friends in one party who do these quests together. **Severity:** high (the quest and its reward are lost for good).
- **Since when:** a friend directly before such a stage was always credited (DA_Azura 20, DA_Mephala 50, TT_SanctusShrine 50), so
  the live build has that part. Finding [471](471-gap-measured-off-the-stage-list.md), not live yet, added everybody level with the writer.
- **Fix (OT3-3051):** the stages are a list, `SLIP_STAGES`, read in the retail lines and written into the tables. Credit leaves them to each
  character. Unlike a vow or a journey they are no step, so a later stage passes over them: the lifted vow and the reward are shared as before.
- **Not found by rule:** nothing in the files marks a failure. Findings [505](505-friend-credited-the-writers-failure.md) (a death)
  and [473](473-jump-to-the-writers-own-ending.md) (another answer) cover what can be told from the data; this list was picked by
  hand from the stages after which a quest's reward can no longer be had. The rest of those are deaths, answers or normal endings.
- **And then?** Checked for each quest, one friend at the wrong stage and the other going on beside them:
  - The friend can finish every one of them, as far as the journal, credit and rewards go (`slips1851.test.ts` walks each road to its end).
  - Not known: the walks. When Taren Andoren (MS_Adulterer) or Uryn Maren (CO_6) has seen one friend, he stops for that friend. Whether he walks on for the
    other can only be seen in a running game.
  - Where the wrong stage does not end the quest (Sanctus, Azura, Mephala 55, Mehrunes, EB_Express, MS_Adulterer), the friend's next step takes the
    other along, up to the reward if the reward's line gives a thing: Azura's Star, the ring, the Razor, the four books. This is the ordinary rule
    for a member level with the writer. It is kinder than the original, where the mistake is final. Who has heard the bad end already
    (Sanctus 110, Mephala 57) stays there.
  - Where it does end the quest (the House quests, CO_6, CO_12a, HH_DisguisedArmor), each keeps their own ending.
  - The next quest of the line is as in the original. HH_SunkenTreasure, HR_Shurinbaal and HT_Shishi ask for "100 or more", which 200 is. After CO_6 100
    Falco has nothing more, for the one who was seen only. Nobody in the files asks after the others.
- **Left as it is:** DA_Sheogorath 55 (the giant netch killed without the Fork) is still shared. If the netch is dead for the friend too,
  refusing the stage would leave them with nothing to do.
- **Proof:** `server/test/slips1851.test.ts` on the retail files through the server's credit code (failed before): each stage above stays with
  the writer, and eight right steps of the same quests are still shared. Not played.
- **Ships with:** a peer image build (server and tables). No engine rebake.
