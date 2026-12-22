# 1024. The server made a buffer for every byte it sent

- **Where:** `server/src/proto/lser.ts` (the event encoder), `server/src/core/movement.ts` (`sweep`),
  `server/src/core/clanout.ts`.
- **Who is affected:** nobody directly; the server's time with many players.
- **Severity:** medium, for 200 players and more; no wrong behaviour.
- **Ticket:** OT3-2481.

## Cause

Found with the profile of 200 stand-in bots in three towns:

- The encoder of every event made a `Buffer` for each tag, number and string and joined them: 403 for a table of 100
  fields.
- 15 times a second the movement tick read every view of every player, to find who had gone out of sight. Mostly
  nobody had.
- Every two seconds each player's whole journal was copied to look for three vampire quests.

## Fix

A body is written into one buffer that is used again, and copied out once. The search for who has gone is left out when
there are as many views as players in sight, because the step before has just marked each of those. The three quests are
looked for in the journal itself.

## Proof

- `lserwriter.test.ts`: 5000 random bodies have the same bytes as the format written out by hand, a body of 3 MB too; a
  refused body leaves nothing behind for the next. The count of buffers failed before (403, now at most 3).
- `sweepskip.test.ts`: two worlds with the same 400 ticks, people walking off, leaving, joining, frames shed. Every
  message is the same with and without the search.
- The encoder alone needs a ninth to a twelfth of the time it did (CPU time, four repeats). What the server gains as a
  whole: `docs/CAPACITY-2026-11-16.md` section 9.

Server only: no engine rebake, the peer image carries it.
