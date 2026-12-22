# 1026. Newcomers keep coming in while the server itself is behind

- **Where:** `server/src/core/loophold.ts` (new), `refuseFull` in `server/src/net/connection.ts`.
- **Who is affected:** everybody in the world on a full evening; nothing below 100 players.
- **Severity:** a safeguard. That Node falls behind at 256 is an estimate (`docs/CAPACITY-2026-11-16.md` section 9).
- **Ticket:** OT3-2525.
- **State:** built, **off by default**. The maintainer decides after the run with 256 players on an idle machine.

## Cause

The admission valve asks how the sim peer is doing. Every message of every player also goes through the server's own
single loop, and nothing looks at that one: its delay is a metric and an alert. With 256 places open and nobody at the
dashboard at night, people would keep coming in while everybody inside already waits for every step.

## The rule

`[server] holdJoinsLoopMs`, 0 = off, 100 = the proposed mark, the one the alert uses.

| when | what |
|---|---|
| the loop's p99 delay is over the mark in three 10 s windows in a row | the world counts as full at the heads it has. Who leaves is not replaced |
| it is under 60 % of the mark in three windows in a row | newcomers come in again, one more every 3 s, so the line does not bring the load straight back |
| fewer than 100 players | never held: then something else makes the loop slow |

A newcomer waits in the line that a full world already has, under "Waiting for a place in the world":

> The world is very busy right now, so newcomers wait for a place. You are number 3 in line and will be let in when it is
> your turn. Keep this page open.

Players inside notice nothing. Whoever drops finds their place kept for two minutes. Staff come in, and so does the
party of somebody inside, as long as the world is not really full.

## What stays

- It does nothing for a server that is behind with the people it has. `/live maxPlayers` does not either: both only stop
  it from getting worse, and people leaving makes it better.
- A sign-in just after the hold began counts as new, also for somebody who left properly a minute ago.
- The marks are not proven. An idle loop reads about 20 ms, because it is asked every 20 ms.

## Proof

`loophold.test.ts`: the windows and the ramp; on the wire a newcomer's number and words, a dropped player back in, staff
and a party friend in, everybody in after it lets go, on the same ticket; a world that is really full still says so and
lets nobody past. `worldline.test.ts` and `simadmit.test.ts` pass. That real load sets it off has not been shown.

Server only: the words are the server's, no engine rebake.
