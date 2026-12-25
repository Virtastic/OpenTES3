# 1288: a friend on the other side killed Graring, and my quest had failed though I only stood by

- **Where:** server `src/core/content-table.ts` `storyGoesOnWith`, table `story-kills.json` (`tools/scan-quests.mjs`).
- **What:** when a party member stands by at a kill, the server asks whether their own story still needs the victim (findings
  [1180](1180-friend-lost-the-giver-my-quest-killed.md), [1273](1273-killed-before-my-quest-asked.md)). A quest of theirs that writes a stage at this death was
  taken for a quest that wants it. Some of those stages are the bad end: the victim's own script writes "he is dead, it is over".
  At a stage where the victim had nothing to say just then, the death was shared and the quest failed.
- **How to reproduce:** two friends in Raven Rock, one for Falco (CO_8 10: talk to Graring), one for Carnius (CO_8a 10: kill him). The second
  kills Graring. Before the fix the first one's CO_8 is over at 150.
- **Who:** friends in one party on different quests, or one who kills without a reason. In the retail files these 12 victims were lost that
  way, at stages where they had a line still to come but none just then: Graring (CO_8 10, 30), Falco Galenus (CO_12 10, 20: you guard him,
  your friend shoots him), the pilgrims and traders you escort (Viatrix Petilia, Nevrasa Dralor, Fonus Rathryon, Pemenie, Teris Raledran),
  Drerel Indaren, Din, Thrud, Ingmar and Sanvyn Llethri.
- **Severity:** high: the quest is over, for good, by somebody else's hand.
- **Fix (OT3-2620):** the table marks an ending that a script writes at a death, when the quest has an earlier ending that does not need it
  (`fails`). Such a death is not the friend's wish: the victim lives on in their story once they have left the place. The endings that a line of
  dialogue writes were known already (`byDeath`, finding 505).
- **Unchanged:** two friends on the same quest share what one of them does; who strikes a blow owns the kill.
- **Proof:** `questaudit-sides.test.ts` "finding 1288": Graring, Falco and every such victim of the retail files at every stage with a line
  still ahead (failed before). Found by `careerdrops.test.ts`, which plays both sides of Raven Rock in one party. Not seen on a real peer.
- **Ships with:** a peer image build (server and tables). No engine rebake.
