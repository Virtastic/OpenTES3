# 1853: the writer's failure was still a friend's when it could be either of two people who died

- **Where:** `server/tools/scan-quests.mjs`, the list `byDeath` of `phase-quests.json` (finding [505](505-friend-credited-the-writers-failure.md)).
- **What:** 505 leaves an ending to the writer when every line that writes it needs somebody dead whom a lower ending does not need. It looked for one
  name common to all those lines. Hrundi has a line for Novor Drethan's death and one for Teres Arothan's, both FG_DissaplaMine 110, and
  the two have no name in common. So the ending was credited, and the friend's contract was over with both of their own people alive.
- **The endings:** four in the retail files. FG_DissaplaMine 110 and IL_Smuggler 200 (Drinar Varyon or Vorar Helas) are the failures. HR_CowardDisgrace 200 is
  written only to who never had the quest, so it never reached a friend. MV_AngryTrader 105 (one of the two guards dead) is a success.
- **How to reproduce:** two Fighters Guild members in one party on the Dissapla contract; Teres dies in one member's story; that member reports to Hrundi
  with the other beside them.
- **Who:** friends in one party on one of these quests. **Severity:** medium (the contract and its pay are lost).
- **Since when:** finding 471, which is not live. Before it the good ending (100), which lies between, kept both failures from a friend.
- **Fix (OT3-3072):** where the lines have no name in common but each needs somebody dead, all of those names count. An ending with one line that needs nobody
  dead stays shared.
- **Cost:** MV_AngryTrader 105 is each character's own now, as 110 (both guards dead) already was: the friend hands in their own glass.
- **Also:** `storyGoesOnWith` reads the same list, so the death of one of these people is no longer taken for something the friend's quest wants.
- **Proof:** `questscan.test.ts` "finding 505", `slips1851.test.ts` and `questaudit-legion-cult-temple.test.ts` on the retail files; all three failed before. Not played.
- **Ships with:** a peer image build (tables). No engine rebake.
