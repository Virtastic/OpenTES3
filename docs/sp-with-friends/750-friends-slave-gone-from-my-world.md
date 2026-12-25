# 750: a slave a friend led out was gone from its place for everybody who stood there

- **Where:** server `src/phase/escort.ts` (`onQuest`, `walks`, `arrivedWithoutThem`).
- **What:** when an NPC starts to follow a player, the party members beside them are on the walk too. Finding 496
  made a member whose journal lacks the NPC's quest a guest: the NPC is back in its place for them afterwards. An NPC
  no quest names has no journal to ask, and the server took "no quest" for "theirs". So:
  - "Wait here" on the way: the friend's own slave stood at that spot for good, in the friend's world as well.
  - "You are free": the slave went for its liberator, but the friend kept the copy. It went on following the friend,
    who never told it to, and was no longer in its cell to be freed.
- **Reproduce:** a party of two at a slave pen; one tells a slave to follow, frees it outside; the other goes back in.
- **Who:** parties. 155 of the 237 NPCs whose lines or scripts make them follow (the scanner's tables) are named by no
  quest stage, nearly all of them slaves. **Severity:** medium: a slave less to free (the Twin Lamps count them) and a
  stray follower.
- **Fix:** whoever told such an NPC to follow is the one it belongs to; everybody else on the walk is a guest, as
  for a quest that is not theirs. They still walk it on when its player drops or dies (findings 210, 296).
- **Proof:** `slavewithfriends750.test.ts`: alone, beside a member, beside the leader, and left on the way; the three
  party cases failed before. `companiontrips.test.ts` (new): silt strider, boat, guild guide, Recall and Intervention,
  each alone and beside the leader, with a relog; the three party trips failed at the parting for this reason.
  Wired server tests, no engine. Server rebuild (peer image). OT3-2429.
- **Checked beside it, no defect:** `escortreward750.test.ts`: at an escort's end the walker is paid, a leader on the
  same step is credited, a member who never took the quest and a stranger are not; the stranger can neither take the
  NPC over nor end the walk.
