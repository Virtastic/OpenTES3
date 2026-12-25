# 778: a friend's fight took the place of the leader's own quest NPC

- **Where:** `server/src/phase/fork.ts` (`request`, `join`, `shares`, `elsewhere`, `watches`, `stayBehind`), `server/src/server.ts` (`onlyWatches`, `variantGuest`).
- **What:** you fight two people in a private fight and join a friend's party. The fight comes along (finding 682). If the friend's quest had set
  one of the two down elsewhere in the same cell, their NPC was gone from there and the one you were fighting stood in his place; killed, he was
  dead for the friend's quest too. If the friend had already killed him, or their quest had sent him away, he stayed held in your fight for as
  long as the other opponent stood, and was missing from your own game when you left.
  The same the other way round: the leader fights and kills the one at home, and the friend beside them, whose own quest had set him down elsewhere,
  lost him too. So did a friend whose quest had set him down at another place in the cell than the leader's.
- **How to reproduce:** B's quest moves an NPC within the cell. A strikes him, where he stands for everybody else, and one more person; A joins B's
  party. B's NPC is no longer where the quest put him.
- **Who:** friends who form a party while one of them fights at least two people. **Severity:** high when it happens (a quest NPC of the leader can
  die in somebody else's fight), rare.
- **Root cause:** `join` gave the leader every opponent that "stands as the shared one", and an NPC placed within his own cell counted as that,
  though since finding 763 the simulator keeps a copy of his own there. The fight's copy was then filed under the leader's key, where the leader's
  copy already was, and replaced it. Opponents the leader does not have were left out of the leader's facts but not of the fight.
- **Fix:** an opponent whom a character's quest placed somewhere else is not theirs, unless the fight is with the one at that very place: they are not
  written into that fight, and at his death they look on (no death, no kill counted), unless a quest of theirs under way still needs him dead (the rule of
  finding 567). An opponent the leader does not share stays behind: that one fight is over, his wounds are kept for the friend (OT3-363), and he is back in
  the friend's own world.
- **Proof:** `server/test/questmpfight778.test.ts` (real server, 6 cases, all failed before the fix); found by `questmpmix.test.ts`, seeds 769, 830, 834
  and 835.
  Server rebuild only. Not run in a browser.
