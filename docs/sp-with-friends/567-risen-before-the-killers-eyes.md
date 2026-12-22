# 567: an NPC a quest had moved stood up again in front of who had just killed them

- **Where:** `server/src/core/worldstate.ts` `restRises`, `variantDeath`, `sweepVariants`, `forkCorpseOf`, `phaseRefused`;
  `server/src/phase/variants.ts` `Variant.owners`.
- **What:** where findings 765 and 1180 meet. An NPC a quest moved is one copy for everybody at that stage. When it is killed, it stands up
  again two seconds later for those whose kill it was not (765). A friend in the party can be one of them: they were away from the
  keyboard, or their own story still needs the dead (1180). If that friend leads the party, the killer stands in the friend's world:
  - the NPC rose before the killer's eyes, two seconds after the blow. In a private fight 1180 takes care that this does not happen;
  - the killer could not search the body at all: the server asked the leader's record whether the NPC was dead;
  - where the quest had moved the NPC to another cell, a bystander could take the quest's item from the body in those two seconds.
- **How to reproduce:** two friends at `HR_Archmaster` 50, the leader idle. The other one kills Venim in the Arena Pit and searches him.
- **Who:** parties at a stage with a moved NPC; the last point also strangers.
- **Severity:** medium: the kill and the quest's item did count for the killer; the rest of the loot was lost.
- **Fix:** the copy remembers whose kill it was. It stays down while one of them looks on and rises within two seconds after they
  left. The body is theirs to search and nobody else's.
- **Left:** as 1180 says: a killer who comes back into that friend's world sees the NPC alive there. In their own it stays dead.
- **Proof:** the tests named "finding 567" in `server/test/questmpcopy765.test.ts` and `server/test/relocatedcorpse.test.ts`; both failed first.
  Not played. Peer image rebuild (server only).
- **Ticket:** OT3-2320.
