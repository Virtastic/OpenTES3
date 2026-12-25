# 1561: a quest step the leader took as their page closed or crashed never reached the friend beside them

- **Where:** `server/src/core/quests.ts`, `creditParty`.
- **What the players notice.** The leader talks to the giver, and their page crashes, is closed or reloaded on a bad line before the step has gone out. They come back and have the step. The friend who stood beside
  them does not, and by the rule "adjacent" gets none of the steps that follow ([1560](1560-the-friend-whose-page-reloads.md) is the same from the other side).
- **Why.** The step waits in the browser and the next page says it at once after the login, some frames before it says in which cell it stands. Party credit asks who stands beside the leader; the server knew no cell
  for them and found nobody.
- **Who:** parties, when the page goes in the one or two seconds before the server has the step, or on a line that had died unnoticed. **Severity:** medium: rare, and then the two are out of step for good.
- **Fix (OT3-3075, server):** until the page has said its cell, the place their record was closed at counts: it is where the line was said. Whom the line took away or sent elsewhere is so for the friend too: the
  leader's page cannot tell it any more (1556).
- **Proof:** `server/test/reloading1560.test.ts` ("1561", a real server and a new page); red before the fix. Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
