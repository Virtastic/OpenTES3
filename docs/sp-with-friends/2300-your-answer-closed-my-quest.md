# 2300: the answer one of two friends gives closed the quest of the other

- **Where:** party credit (server `src/core/quests.ts` `creditMember`, unchanged); tables `phase-quests.json` (`tools/scan-quests.mjs`, the list `slips` of
  finding [1851](1851-a-friends-mistake-was-mine-too.md)).
- **What:** two friends in one party stand at the same stage. One gives an answer that ends their own way to the reward, and party
  credit handed it on. The other, who had not said a word, had given it too, and the person who rewards turned them away.
- **The stages** (writer and friend at the first number, the writer's word is the second):

  | Quest | Word | What the friend lost |
  |---|---|---|
  | TG_SS_ChurchPolice 10 -> 60 | Danso Indules is told whose goblet it is | Stacey's 100: standing in the Thieves Guild. Nothing else moves the quest from 60 |
  | IL_Courtesy 10 -> 70 | the riddles are lost to Salyn Sarethi | Frald's book, and half of the Legion's thanks |
  | HR_ClearSarethi 95 -> 110 | Lloros Sarano is asked before Athyn Sarethi is told | Athyn's 100: standing with Redoran, and reputation |
  | TT_MaarGan 60 -> 110 | Tuls Valen is asked for duties before the pilgrimage is reported | his book, and standing with the Temple |
  | IC27_Oracle_A 10 -> 50 | Adusamsi gets her ring from who was never sent for her | for the friend Lalatia did send: Lalatia goes on to the next errand, without the ring and the standing |

  And thirteen refusals, "no" to a person who does not ask again: DA_Mephala 30, EB_Actor 35, EB_Bone 30, EB_DeadMen 40, EB_Invisible 40,
  EB_Pest 26, EB_Unrequited 30, MS_Apologies 7, MV_BountyHunter 40, MV_LostRing 30, MV_RichPilgrim 30, MV_TraderAbandoned 30,
  MV_WanderingPilgrim 40. The friend had refused too and was never asked. Refusals that can be taken back (Skaal village, the raven, Vivec) are left alone.
- **How to reproduce:** two party members at TG_SS_ChurchPolice 10. A tells Danso Indules where the goblet is from. B gives it to them
  as a gift, and Stacey only says that B should not have told.
- **Who:** friends in one party who answer differently. Two strangers side by side are not affected. **Severity:** high for the goblet, the
  riddles, Varvur Sarethi and Maar Gan (the reward is lost for good), medium for the refusals.
- **How it was found:** every two ways through one quest (825 pairs, 477 extra plans) played by two characters of the quest model on the real
  server, in both orders, as one party and as strangers (`server/bots/questfork.ts`). IC27_Oracle_A was found apart from it, by the hunt of finding 1622.
- **Fix (OT3-3377):** the five are in the list of 1851, the refusals in a list of their own (`REFUSED_STAGES`). Each keeps their own answer. Who
  refused is not taken along by the friend's yes itself; a later stage with a number above the no does take them along (finding
  [2586](2586-seven-more-answers-that-were-mine-too.md)), and who only went wrong is taken along by the next one, as in 1851. A
  question the talker opened is still asked of the friend at their next talk with that person (finding [436](436-unanswered-choice-menu-lost.md)).
- **Adusamsi (IC27_Oracle_A 50):** the line that takes the ring also takes them away. While the friend at 10 follows the other's world they do not
  see Adusamsi; in their own world they do, and can still help them. Tried on the real server in review, whether the server hears first that
  Adusamsi is gone or that the stage is reached.
- **Left as it is, for the maintainer:** a question with two *good* answers. The first of two friends to answer Gilnith (MV_DeadTaxman 80 or 85),
  Tinti (MV_InnocentAshlanders 80 or 85), Nuncius (BM_Morale 93 or 95) or Gadayn (EB_Unrequited 70 or 80) answers for a friend who has not yet
  answered. The friend gets that answer's ending and its things, not their own choice. To leave such a question to each means that a friend
  who only came along must answer it too before the quest goes on for them. That changes how a party plays, two days before a release.
- **Proof:** `server/test/ownanswer2300.test.ts` on the retail files through the server's credit code (failed before): the word stays with the
  writer, the friend goes their own road to its end, and the right steps and every yes are still shared. Played: `s2234` on 36aaf16f6, 24 December, 21:39 UTC, VERDICT 2300 PASS for the stolen goblet (`rc-36aaf16f/z0way-on.out` 110); the other quests by the test alone.
- **Ships with:** a peer image build (the tables are made in it; no server code changed). No engine rebake.
- **Since when:** not live. The live build refuses these as a gap (each skips a listed stage). Finding
  [471](471-gap-measured-off-the-stage-list.md), new with the Christmas build, credits a friend who stands where the writer stood.
