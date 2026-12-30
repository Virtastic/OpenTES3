# 2589: the price list lay in my friend's chest only

- **Where:** "The Price List" (EB_TradeSpy, Ebonheart). The step a friend is credited with: `creditMember` in `server/src/core/quests.ts`,
  `stageReached` in `server/src/server.ts`.
- **What:** Mevure Hlen says whose prices she wants to know (30), and the same line lays the letter into the chest in the company hall. It is the
  only copy in the three games, and her one line that goes on (50) asks for it. The friend who stood by was credited with 30 and got no letter:
  what a line lays somewhere is in the world of whoever spoke. The line that lays it is said below 20 only, so she could not be asked again.
- **How to reproduce:** two friends in a party, both at 20. One asks her; both have 30. They part, and the other one opens the chest: no letter.
- **Who:** friends in one party who both have the errand. Not a player alone, not strangers. If the writer hands the letter in with the friend
  beside them, the friend is credited with 50 and nothing is missed. **Severity:** medium: a side quest, but it stops for good.
- **Fix (OT3-3527, server):** what the line of a credited stage lays into a chest is laid into the friend's chest too, once each. What a line puts
  into a person's pack is not: that is the thing the writer handed over. The same for a step credited late (finding 1560).
- **What stays as it is:** beside the party's leader everybody sees the leader's world, and the leader's letter is the leader's to take (OT3-273).
  The friend's own letter is there when they come without the leader, or once they have left the party.
- **Which stages it touches:** of the five lines in the three games that lay something into a chest, two write a stage that credit can give:
  EB_TradeSpy 30 and TG_VintageBrandy 10 (never a stop: a second bottle stands in the same house). The other three write a quest's first stage,
  which credit never gives.
- **Whoever stands at 30 without a letter already:** not repaired. Nobody can tell at a login a letter that never came from one that was taken
  (finding [1558](1558-the-errands-object-not-in-the-chest.md)). Staff can give it.
- **Switch:** none of its own; under `[sharing] stageEnables` (on by default), as the rest of what a stage does in the world.
- **Proof:** `server/test/laidforyou2589.test.ts` (two friends and a stranger on a test server; the retail tables). Written, **not run**. Played by
  nobody: unproven.
- **Needs:** the server image. No engine image, no new tables.
