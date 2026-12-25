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
- **Not covered:** a server that stops within those seconds. After a restart, a late report that comes before the server has read the hunter's cell again: the hunter stands once
  too often. A character already stuck: the count of living hunters is not in the record in a way that proves it; staff
  `/quest set <player> BM_Ceremony2 50` or `BM_BearHunt2 30`, with the player's own account. Except a character of the live build at their first login: [2125](2125-hunters-that-were-taken-away-are-waited-for.md).
- **Proof:** `server/test/hunterwithoutowner890.test.ts` (closed before the count: it stands again, failed without the fix; closed after the count: it is gone; the count comes with the next session: nothing stands
  again). Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
