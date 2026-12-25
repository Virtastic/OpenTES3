# 1480: a friend joined with a fight in which one lay dead already, and the leader's own NPC was gone from the simulator

- **Where:** `server/src/phase/fork.ts` (`join`, `merge`, new `layDown`).
- **What:** you fight two people in a private fight, kill one and join a friend's party while the other still stands. For the friend, who leads, the
  dead one is alive. He stood on their screen, but nobody simulated him: no blow reached him. If the friend struck him, that fight did not end, not
  when the second opponent fell and not when you left the party. The same when the friend had a fight of their own and the two became one (finding 687).
- **How to reproduce:** Bo strikes two and kills the first. Bo joins Ada's party, Ada leads. Ada strikes the first one.
- **Who:** friends who form a party in the middle of a fight with two or more. **Severity:** high (a quest NPC of the leader out of reach). A relog, leaving
  the cell or the friend leaving did not mend it; the end of the fight did, if nobody had struck him meanwhile.
- **Since when:** finding 682 (`8dd5ed270`), which lets a fight come along into the leader's world. Not on the live build: there it ended.
- **Root cause:** a death in a fight waits for its end to be written down (finding 771), and until then the dead copy keeps its place under the key of
  the fight. That is the leader's key too once the fight is in their world, so the dead copy lay where their living NPC belongs.
- **Fix:** when a fight moves into a leader's world, a death the leader has no part in is written down at once for whoever was there, and the dead copy
  gives up its place. A death the leader has a part in waits as before.
- **Proof:** `server/test/questmpfell1480.test.ts` (real server): the leader's NPC is simulated at once, her blow lands and her fight ends; the kill, its quest stage
  and the body with what was on it stay the friend's, also after leaving the party and after a relog; two fights that become one; a third fighter
  who stays behind or comes along. Five of the seven cases failed before the fix; the other two hold what must not change. Found by
  `questmpmix.test.ts`, seed 762.
  Server rebuild only. Not run in a browser.
- **Limit:** a third fighter who stays behind shares the key of the fight with the leader. The leader's living NPC is then simulated where that one stands too,
  unseen by them.
- **Ticket:** OT3-2674.
