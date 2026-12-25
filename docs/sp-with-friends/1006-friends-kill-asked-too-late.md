# 1006: you and a friend killed somebody the leader's quest had changed, and the friend's world did not know of it

- **Where:** `server/src/core/worldstate.ts` (`actorDeath`, the branch for a copy that a quest enabled; `payCapturedDeath`) and
  `server/src/server.ts` (`onDeathCredit`).
- **What:** the third place with the mistake of finding 631 (and OT3-1472): a question about the friend's world was asked **after** the
  leader's own `dead` fact of the same death had been written. A party friend is shown the leader's world, so the answer had changed.
  Three reads did it:
  1. "does the friend's world hold this copy", asked only when the base world holds the actor as well (Tymvaul in Rimhull): with the
     leader first on the server, the friend saw no death and got no `dead` fact, no kill count and no OnDeath;
  2. "is this OnDeath theirs": the friend strikes the blow for a quest of their own, the leader still needs the actor and keeps them. The
     friend's new `dead` fact differed from the leader's world, so the killer's own OnDeath was refused;
  3. "who is owed what the body carried": same case. Only the viewed world was asked, so the killer never got the quest item.
- **How to reproduce:** two friends in a party, the leader on the server first; both have an NPC enabled by a quest who also stands in the
  base world; kill them together (1). Or: the friend kills an NPC their quest wants dead while the leader still has a line to hear (2, 3).
- **Who:** the party member who follows the leader. Alone, beside strangers or in another place: not affected.
- **Severity:** high: a kill stage, its script or its item is lost for that friend.
- **Fix:** (1) is read for every witness before any death is written; for (2) and (3) whoever has just taken the death as their own fact
  is its owner. The other readers of a death were checked by reading: a private copy's death (`variantDeath`) and a death in the shared world
  ask before anything is written, and `noteBorrowedUse` is about using an object, not a death. None left.
- **Proof:** `server/test/friendcopykill.test.ts`, both join orders: together, changed for the leader only, a stranger beside them, a
  friend in another place, a leader who still needs the actor (six cases failed first). `bloodmoondrops.test.ts`: its counter-check, which had
  stopped failing after some kills in one world, is how this was found. Not seen on a real peer yet.
- **Ships with:** the server (peer image). No engine rebake, no tables. OT3-2691.
