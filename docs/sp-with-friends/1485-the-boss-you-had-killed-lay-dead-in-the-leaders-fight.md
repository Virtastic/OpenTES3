# 1485: a friend who had already killed a quest's boss saw a corpse when the party leader's quest brought that boss in

- **Where:** `server/src/core/worldstate.ts` (`sendDelta`).
- **What:** you have done a quest and killed the boss it brings in (Almalexia, Feruren Oran). You join a friend who is not that far yet; in the friend's world, which
  you see as long as the friend leads, the boss is still hidden. The friend's quest brings the boss in. On your screen the body appears, in the place where everybody
  else sees somebody alive and fighting.
- **How to reproduce:** kill the actor, join a party led by somebody for whom the actor is not there yet, stand beside them when their quest brings the actor in.
- **Who:** friends who help with a quest they have done. **Severity:** high for that fight. A new page load after the actor has come in is right.
- **Root cause:** the page was told "shown" and nothing else. Showing a body does not raise it; the page raises one only when the message says so, and the server
  said so only when the leader's own world had had the actor dead.
- **Fix:** whoever has killed the actor in a game of their own is told to raise it, whenever it is shown to them alive in the leader's world.
- **Proof:** `server/test/questmpagain1485.test.ts` (real server, two cases, both failed before the fix; a third friend who never met the actor gets the plain message as
  before). Found by `questmpmix.test.ts`, seeds 762 and 764. What the page does is read: `objects.lua` raises on `revive` alone, and `actors.lua` raises by the
  simulator's health values only a body whose death no record of the cell has told.
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2738.
