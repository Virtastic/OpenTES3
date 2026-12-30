# 2586: seven more quests where the answer of one friend was the other's too

- **Where:** party credit (`server/src/core/quests.ts` `creditMember`, unchanged); the lists `SLIP_STAGES` and `REFUSED_STAGES` in
  `server/tools/scan-quests.mjs`, which findings [1851](1851-a-friends-mistake-was-mine-too.md) and
  [2300](2300-your-answer-closed-my-quest.md) began.
- **What:** two friends in one party. One gives a wrong answer or says no, and the other, who had said nothing, had said it too.

  | Quest | Answer | What the friend lost |
  |---|---|---|
  | A1_6_AddhiranirrInformant 12 -> 53, 56 (main quest) | the agent is told where Addhiranirr is | the quiet way: at 53 only the angry one is left (her liking at 70 or 80). **A friend who was done (45) was moved back into it:** Caius asks for exactly 45 or 60 |
  | TG_SS_Generosity1 10 -> 30 | the Hlervu locket is handed to Bolvyn Venim | the credit for 50, 55 and 100 |
  | TG_SS_Yngling 10 -> 50 | the ledger is handed to Yngling, who tears it up | Stacey takes it for lost and closes the errand at 110, without standing |
  | MV_RunawaySlave 20 -> 36 | Reeh-Jah is left to himself | he is not to be led any more |
  | MV_MonsterDisease 30 -> 48 | Din is threatened | he does not talk about it again |
  | MS_Adulterer 0 -> 100, friend at 30 | Deldrise is told there is no time | the report, and its 250 gold |
  | MS_BarbarianBook 10 -> 100 | Thrud is told no | he does not come along, and Drathas's lower price (asked for at exactly 40) is out of reach |

- **How to reproduce:** two party members at A1_6_AddhiranirrInformant 12. B sends the agent away and wins Addhiranirr's word (45). A tells
  the agent where she is. B goes to Caius, who sends them back to her.
- **Who:** friends in one party who answer differently. Strangers are not affected. **Severity:** high for Addhiranirr (the main quest goes on,
  but only once she likes the player again), medium for the others.
- **How it was found:** the review of finding 2581 named three. Then every quest written in talk that has an answer before its last stage was gone
  through: 289 of 709. 169 were read line by line, 120 by the journal entry and by who says it.
- **Fix (OT3-3501):** the first three quests are in the first list, the refusals in the second. The friend stays where they were, is still
  asked, and goes their own road. The friend's yes itself, the next step, does not talk the other round. What comes after it does take along who
  refused, where its number is above their no: MV_RunawaySlave 36 to 97 and 100, MV_MonsterDisease 48 to 49, and by the same rule probably
  MS_Adulterer 100 to 120 and 130. That was so before, and does them no harm.
- **Left as it is, read and on purpose:**
  - *The road goes on for both after the answer:* MV_DeadTaxman 40 and 45, MV_SlaveMule 40, DA_Boethiah 45, TR_Champion 60, EB_False 56,
    MS_EstateSale 23, EB_Unrequited 80, EB_Invisible 80, HH_EbonyDelivery 50, HH_BankFraud, HH_EggMine 200, IL_MaidenToken 70. A friend left
    behind there would lose everything the two do together afterwards, which is more than the answer costs.
  - *Was never shared:* IC2_Muck 20, no spell wanted of Chaplain Ogrul. The yes beside it (15) is each one's own choice (finding
    [504](504-friend-past-a-picked-reward.md)): a friend below it is not taken past it, and one who stands at it has given the other answer.
  - *Asked again:* the Skaal quests of Bloodmoon, Vivec, the Hortators, MV_BountyHunter 120 and 130.
  - *Ends the quest at once:* was each one's own already (093).
  - MS_Bouncer 200 is a no to the first question; a friend at 20 to 40 is kept by the gap rule.
- **The way out for whoever is hit before this ships** (for support; read in the lines, not played). The journal says that Addhiranirr's place was
  told to the agent, and Caius keeps asking whether the player has spoken with her:
  1. Go to Addhiranirr in Vivec, St. Olms, and ask about the "Census and Excise agent". She is angry. That is needed once.
  2. Raise her liking to 70: Admire, or Bribe, in Persuasion. A failed try lowers it; try again, or come back with a better Personality or Speechcraft.
  3. Close the talk and speak to her again. She forgives (stage 60). With a liking of 80 or more step 1 does it at once.
  4. Go back to Caius. He also wants what Huleeya and Mehra Milo know, as always.

  The 300 gold she can be offered outright come only much later in the main quest. Before that, gold helps only as a bribe.
- **What stays:** who corrects the slip afterwards (steals the locket again and brings it home) goes on alone; the friend has their own locket to bring.
  Din: when who left him at 48 comes back and cures him after all (49), the friend at 30 is stopped by the gap rule and has to do it alone.
- **Proof:** `server/test/answers2586.test.ts` (rows by hand, and against the retail files), and rows in `slips1851.test.ts` and
  `ownanswer2300.test.ts`. Not run yet, not played.
- **Ships with:** a server image (the tables are made in it). No engine image.
- **Since when:** in the Christmas release (its lists lack 53 and 56; checked by the coordinator). A friend who stands where the writer stood, or further, is credited since finding [471](471-gap-measured-off-the-stage-list.md).
