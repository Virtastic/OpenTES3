# 3637: a quest walk kept for the minute's limit: legs skipped, and an old walk after a newer one

(Numbered by its ticket, OT3-3637. Found by reading, not seen in a run.)

**Where.** `server/src/core/scriptorders.ts` (`overLater`, `settle`, the line for a body).

**What.** One person takes 30 orders a minute from one player's scripts. A walk over that is kept until there is room (OT3-2504).
1. After ten seconds its script heard "over" all the same, said the next leg, and that one took the kept one's place: the person cut across to
   the last leg.
2. When the next walk had to wait in the line for a body of its own, the older kept one was not ended. It could go out later, after the newer one.

**Who.** Quests with walks in many legs, in a full minute only. Severity: low.

**Mend.**
1. While this very walk is still to go out, "over" waits. It comes when the walk is given up (two minutes, a fight, asked along, gone), and
   not at all when the walk is sent: then the arrival says it.
2. A newer walk of the same player that waits in the line, or is dropped, ends their older kept one. A friend's walk for the shared body stays.

**Proof.** `scriptorders.test.ts`, three tests, red before. Not played. **Needs:** server image.

**Left open.** Somebody who goes with the player is sent off by a kept walk also when they were told to wait and asked along again within that
minute. To mend it the server would have to take "does not go with them just now" for "was told to wait", and that is also true for a
moment when a page loads: a story person could then never leave.
