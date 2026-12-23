# 1033. A timer in a script had the whole character written to disk every 1.5 seconds

- **Where:** `server/src/core/quests.ts`, `storeCharMemberVar`.
- **Who is affected:** the server with many players, and only with script classes on: then a page files the variables of the
  scripts it runs itself.
- **Severity:** medium with 200 players or more.
- **Ticket:** OT3-2779.

## Cause

A page looks at the variables of its scripts once a second and files what has changed. A timer has always changed. Each value is
the character's progress, so it was written within 1.5 s, and with it all that is known of the character. By the retail files one such variable
is near a player in Balmora; the worst places have 17 to 32 (Old Mournhold's sewers, the Mortrag Glacier).

## Fix

From the sixth change on, none more than 3 s after the last, the write may wait 10 s. A quest's state that moves on a few
times is written at once as before, and so is a variable that had rested. Any other progress still writes the character
at once, the timer with it. If the server is killed, a running timer may be 10 s behind.

## Proof

`server/test/classtable1031.test.ts`: 60 changes, one a second: 5 written soon and 55 that may wait; five steps of a quest
in five seconds are all written soon.

Measured on a busy laptop:
- The real store, 20 characters with one timer each, 40 s: 400 writes before, 180 now (the first five changes of each are still written soon).
- The Node bench, 100 players in three towns, script classes on, **before** the fix: saving characters was 1.9 % of the busy
  time without page traffic and 7.9 % with one timer for each player. The run with the fix was throttled and says nothing.

Server rebuild.
