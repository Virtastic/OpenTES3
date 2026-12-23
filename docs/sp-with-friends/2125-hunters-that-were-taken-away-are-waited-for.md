# 2125: a character of the live build in the middle of a werewolf's hunt waited for hunters who were taken away

- **Where:** `server/src/core/stuckrepair.ts` (`WAVES`), `playerstore.ts` (`huntsSeen`).
- **What:** the hunters in the tombs of Skaalara (BM_Ceremony2 50) and the trackers of the spirit bear (BM_BearHunt2 30) come in waves. A script places each and adds one to `huntercount` /
  `trackercount`; each takes one off as it dies. The stage comes when enough are dead and the count is zero. The live build removes every enemy a script placed when
  its player signs out, and all of them at each stop of the server. The count stayed. So whoever signed out with a hunter standing waits for somebody who does not exist, on this build too.
- **Who:** werewolves of the live build between 10 and the end of either hunt. The release signs everybody out. **Severity:** high: main quest, only staff could help.
- **Earlier findings** (637, 1459, 1555) left this open: the record did not prove how many stand. For a record of the live build it does: nobody but who the place has of its own.
- **Fix (OT3-3238):** the first login of a character on this build sets the count to that number: none in the tombs, in the other hunt those of the three trackers who are not dead for them.
  The stage is written by a hunter's own script. If enough are dead and nobody stands, the dead are counted one short, so that one more comes; with them the hunt ends.
  Before the hunt has begun nothing in the counts is the character's own (637): they are cleared.
- **Others looked for:** of everybody a script of the three game files places, only these two and the three werewolves of the Ristaag ([2126](2126-the-ristaag-after-a-login.md)) are counted.
- **Once:** `huntsSeen` is set on every character at the first login, and at the creation of a new one. From then on the hunters are kept (636, 890, 1555) and the counts are right.
- **Limits:** a live server that was killed, not stopped, leaves its hunters in the cell; then one or two more than counted stand there. Staff row as before.
- **Rollback:** the live build carries the mark through unread. Who hunts on it and comes back is not repaired again.
- **Proof:** `server/test/oldhunts2125.test.ts`: the game's scripts play the hunts to the end, with the records as they are (they never end) and after the login. Not played.
- **Needs:** server rebuild only. In the live build 8093645c: the cause, yes.
