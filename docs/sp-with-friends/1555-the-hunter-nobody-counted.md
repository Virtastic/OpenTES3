# 1555: a werewolf's hunter killed, the page closed before the count, and the hunt never ended

- **Where:** `server/src/core/deathscene.ts` (`onSpawnDeath`), `server.ts` (`onDeathCredit`), `worldstate.ts` (`sweepPrivateSpawnsOnly`).
- **What the player notices.** Two steps of Bloodmoon's main quest as a werewolf send enemies in waves: the Skaal hunters in the Tombs of Skaalara (BM_Ceremony2) and the trackers of the
  spirit bear (BM_BearHunt2). A script places each and adds one to `huntercount` / `trackercount`; each takes one off as it dies, and the stage (50, 30) comes when enough are dead **and the
  count is zero**. The script reads the death only when the fall has ended, 2 to 4 s after the blow. If the page closes in those seconds, the body is
  taken away with its owner, nobody takes the one off, and zero is never reached. No enemy is left to kill, and the quest stands still for good.
- **Who:** a werewolf, alone or with friends, script classes on or off. Some 10 to 12 kills, 2 to 4 s each: a page that closes at any moment of the fight has a fair chance to hit one.
  **Severity:** high (main quest, no way back).
- **Why the earlier fixes miss it:** [890](890-hunter-killed-while-its-friend-is-away.md) keeps a hunter owed when its character was not there at the death. Here they were.
  [1430](1430-the-kill-its-script-never-read.md) and [1554](1554-a-kill-that-only-counts-left-too-soon.md) show a death again, which needs a body that belongs to the place.
- **Fix (OT3-2853):** the server watches such a death until the page has reported the count, or has had the body on screen for 8 s. If the page is gone, or has left the place, before that,
  the hunter is owed as in 890: it stands again where it was placed, for its character alone, and can be killed and counted.
- **Added in review:** the reports are matched to the deaths as in 1554 (by `huntersdead` / `trackersdead`: the script that places the next hunter writes the other count). A report that was
  still in the page's outbox when the line dropped takes the debt back, and an owed hunter does not stand before its character has been back for 20 s. The mark is kept with the hunter's
  row, so this also holds when the server restarts while the hunter is owed.
- **A server that stops within those seconds (OT3-2853):** who waits for the count was only in memory. Now the hunter's row keeps what `huntersdead` / `trackersdead`, which only ever go up, come
  to once this death is counted. After a restart the character's record is held against it, before anything new is counted: one short, and the hunter is owed as above (a late report still takes that back); reached, and it
  is gone. Never on a guess: the hunt ends at a count of zero only, so one hunter too many would be as final as one too few. Of all whom a script of the game places, this touches the hunters, the three trackers and the werewolf of the bear hunt.
- **The first stop does not gain from it.** The mark is written at a death, by a server that has the mend. When the server that is to be replaced by it stops, a hunter felled in its last seconds and not yet
  counted is lost as before. The hunters still standing are kept (636). From then on every stop is covered. So: no hunt in the tombs or against the trackers should be under way at that one stop.
  Going back to the old image is such a stop too: the old server does not read the mark.
- **A hunt that already stands still** (by the scripts, not played) does not come free by leaving and coming back, dying or signing in again. The scripts place somebody only while the count is below 3 and fewer than 12
  (trackers: 10) are dead, the hunters' stage is written only by a hunter's own script at a count of zero, and nothing sets the count back. The recount of [2125](2125-hunters-that-were-taken-away-are-waited-for.md) runs
  once for a character, at their first login on this build, so it does not come again. Staff can free them with `/quest set`, as below.
- **A repair that is possible, not built:** the recount of 2125 once more, under a new mark, at the login of whoever is in the middle of either hunt: the count is who really stands or is owed; with enough dead and nobody standing, the dead
  are counted one short, so that one more comes and ends the hunt. Before it is built: a row with the new mark that is one short has to count as standing, and a late report of the last session, which carries the page's own
  number, must not undo it. Whom it could help: only who lost a count at a stop of this build without the mend.
- **Not covered:** a debt from before a restart (`uncounted`) whose late report comes before the server has read the hunter's cell again: the hunter stands once too often. A character already stuck: the count of living hunters is not in the record in a way that proves it; staff
  `/quest set <player> BM_Ceremony2 50` or `BM_BearHunt2 30`, with the player's own account. Except a character of the live build at their first login: [2125](2125-hunters-that-were-taken-away-are-waited-for.md).
- **Proof:** `server/test/hunterwithoutowner890.test.ts` (closed before the count: it stands again, failed without the fix; closed after the count: it is gone; the count comes with the next session: nothing stands
  again). `server/test/huntstopped1555.test.ts` (the server killed before the count, after it, between two, and with a late report): written, **not run**. Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
