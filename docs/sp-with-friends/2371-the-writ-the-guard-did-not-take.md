# 2371: two friends on one writ, and the guard no longer took the killer's

- **Where:** `server/src/core/quests.ts`, `creditMember`; rule 8b of [party-credit-rules.md](party-credit-rules.md).
- **What the original does:** a Morag Tong writ makes a murder legal. When the target dies, its script looks at your bounty: stage 80 if it rose (somebody saw you), 90 if it did not. A guard
  who arrests you takes the writ for a murder at exactly stage 80, or at 100, which is what 80 becomes when you report it. At 90 there is no crime to excuse. Reported, 90 becomes 110 on four writs (Sadus, Saren, Vendu, Yasalmibaal) and 100 on the
  other twelve.
- **What happened:** you strike the last blow and are seen: 1000 gold on your head, stage 80. Your friend has the same writ and only stood there: their page writes 90 for them.
  Party credit then moved you from 80 to 90, because 90 is the higher number. The same happened when the friend's page spoke first: you were at 90 before your own page said 80, and
  the journal does not go back.
- **What you lost:** the writ no longer counts at the arrest. You pay 1000 gold or go to jail for an honourable murder. On the four writs that end at 110 it never
  counts again; on the others it does once you have reported the kill, if no guard meets you first.
- **Two targets on one writ** (Ethal Seloth and Idroso Vendu; Navil and Ranes Ienith) have a stage for the first death, 75 seen and 85 unseen. There you were moved from 75 to 85, and
  the 80 your own second kill writes is lower than 85, so the journal does not take it. At 85 nobody pays, and the next writs ask for this one: unless a friend's 90 came along, the
  Morag Tong's line stood still.
- **How to reproduce:** two members in one party with the same writ, together at the target. One kills in front of a witness. Look at the killer's stage a second later.
- **Who:** friends who do writs together, all 16 writs whose target writes the two stages. **Severity:** high.
- **Fix (OT3-3338):** a friend's unseen stage (85, 90) is not credited to somebody at a seen one (75, 80), nor to somebody still below them whose crime the simulator reported within the
  last five minutes and who has not paid: it reports the crime before the death (finding 398), and their own page then writes their stage. Each reports from where they stand and is paid
  the same gold.
- **Proof:** `server/test/writcrime2371.test.ts`, every writ of the retail files through the server's own credit code: the killer seen and the friend not, in both orders; both seen; nobody
  seen; both kinds of writ; paid stays paid. Red without the rule, and red with only its first half. Not played.
- **Elsewhere:** counted over all quests: which exact stage a line or a script asks for, while party credit can move somebody from it to another arm of the same `if`. Outside the Morag Tong
  that is seven steps in five quests (MV_RichPilgrim, DA_Sheogorath, MS_ScrollSales, BM_Water, BM_Earth). In each the exact stage only opens the quest's own next step, and the credit is
  past it: no guard and no giver is lost. The count sees arms of one `if` only, not two lines of a dialogue.
- **Not repaired:** who was already moved keeps the stage.
- **Ships with:** a server rebuild. No engine rebake.
