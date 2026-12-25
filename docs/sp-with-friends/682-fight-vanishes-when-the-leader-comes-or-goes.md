# 682: a private fight vanished when the leader walked in on it, left it, or the party synced to someone else

- **Where:** `server/src/phase/fork.ts` (`gather`, `rekey`), `server/src/server.ts` (`refreshParty`, `syncPhases`,
  `changeFact`).
- **What:** a private fight's copy is filed under one phase key: the key of the world its people stand in. That world
  changes whenever the party's anchor comes or goes. The copy stayed under the old key, nobody stood there any more, and
  the 2 s sweep retired it.
  - Brannoc fights a townsman alone; the leader walks in to help. The opponent stands calm again at full health.
  - Four friends fight; the leader dies and respawns, uses Recall, or loses the connection. The same for the other three
    when the leader's story differs in that cell.
  - The leader syncs the party to a member mid-fight, or a quest changes anything else in the cell. The same.
- **Known before as design:** finding 196 ("a merge of fork copies does not exist") and 342 left it as the disengage
  rule. With three or more friends who split and meet again it is the normal case, not a corner.
- **Live:** not seen in nine days (11 fights, parties of one or two).
- **Reproduce:** `server/test/grouphost682.test.ts`, the "finding 682" tests.
- **Who:** any party. **Severity:** high.
- **Fix:** whoever stands in the fight takes its facts (the anchor whose world it now is, and friends who follow a
  member). Its copies are re-filed under the new key, with their wounds, by the message escorts already use
  (`VariantRehome`), before the peer is sent a cell state without them. A friend who only looked in is out of the fight
  when they walk away.
- **Not covered:**
  - The new anchor has a story of their own about that very opponent (they killed him before): he is not in their world,
    so the fight still ends there, with the wounds kept for five minutes.
  - The anchor leaves and the remaining friends' own stories differ in that cell: they no longer share a world, so the
    fight stays with the larger group.
- **Proof:** four tests, all fail on the old code. Neighbour files
  (`phasefork`, `partyphase`, `escort`, `questloot`, `phaserekey`, `phasebudget`): 137/0. Server rebuild only; the
  peer's half (`variants.lua` `rehome`) exists and was only read. Not played in a browser. OT3-1968.
