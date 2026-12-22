# 778: a friend's fight took the place of the leader's own quest NPC

- **Where:** `server/src/phase/fork.ts` (`join`, `shares`, `stayBehind`).
- **What:** you fight two people in a private fight and join a friend's party. The fight comes along (finding 682). If the friend's quest had set
  one of the two down elsewhere in the same cell, their NPC was gone from there and the one you were fighting stood in his place; killed, he was
  dead for the friend's quest too. If the friend had already killed him, or their quest had sent him away, he stayed held in your fight for as
  long as the other opponent stood, and was missing from your own game when you left.
- **How to reproduce:** B's quest moves an NPC within the cell. A strikes him, where he stands for everybody else, and one more person; A joins B's
  party. B's NPC is no longer where the quest put him.
- **Who:** friends who form a party while one of them fights at least two people. **Severity:** high when it happens (a quest NPC of the leader can
  die in somebody else's fight), rare.
- **Root cause:** `join` gave the leader every opponent that "stands as the shared one", and an NPC placed within his own cell counted as that,
  though since finding 763 the simulator keeps a copy of his own there. The fight's copy was then filed under the leader's key, where the leader's
  copy already was, and replaced it. Opponents the leader does not have were left out of the leader's facts but not of the fight.
- **Fix:** an opponent whom the leader's quest placed somewhere else is not theirs to fight, unless the fight is with the one at that very place. An
  opponent the leader does not share stays behind: that one fight is over, his wounds are kept for the friend (OT3-363), and he is back in
  the friend's own world.
- **Proof:** `server/test/questmpfight778.test.ts` (real server, 4 cases, all failed before the fix); found by `questmpmix.test.ts`, seed 769.
  Server rebuild only. Not run in a browser.
