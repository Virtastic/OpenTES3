# 1183: your quest sent somebody away whom a friend a step behind had still to speak to

- **Where:** as [1182](1182-friend-further-on-lost-them-again.md).
- **What:** a friend *one step before* the stage took its effect as well. That is right while the line is being said (it may move
  somebody before it writes the stage, and party credit then brings the friend along). It was also done when credit had not brought them along:
  - The effect comes later than the stage. Ingwold (MS_HatAndSkirt 50) and Satyana (MS_ArenimTomb 100) leave when their player
    next comes back to the place. A friend who was elsewhere at the stage and walks in with the player lost them at 1 and at 50: nobody left to
    talk to, the quest open for good.
  - The stage is one that credit leaves to each character (an answer, a dream, a journey).
- **How to reproduce:** both have the quest from Ingwold; A finishes it while B is in another town; they come back to Ingwold together.
- **Who:** parties whose members are not on the same step. **Severity:** high for that quest.
- **Fix (OT3-2446):** once the player's journal has the stage, a friend still behind it does not get its effects. They come with the friend's own step.
- **Proof:** `server/test/sides1182.test.ts` "finding 1183" (failed before); `questaudit-sides.test.ts`, four people of the retail files.
  Not seen on a real peer.
- **Ships with:** a peer image build (server only).
