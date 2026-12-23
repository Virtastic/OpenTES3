# 1038. Newcomers keep coming in while the world runs in slow motion

- **Where:** `server/src/core/simhold.ts` (new), on the door of `core/loophold.ts` and the line of `core/worldline.ts`;
  `refuseFull` in `server/src/net/connection.ts`; the reading in `server/src/server.ts`.
- **Who is affected:** everybody in the world on an evening with many new players.
- **Severity:** a safeguard. Not seen live (never more than 2 occupied places in the 9 days looked at). Measured in November:
  100 bots, 40 of them over 25 areas, ran at 0.136 of real time.
- **Ticket:** OT3-2938.
- **State:** built, **off by default**. The maintainer decides, together with the number of places to open with.

## Cause

One simulator plays the world for everybody. The more separate places people are in, the slower it goes, for all of them:
NPCs walk and strike in slow motion. The admission valve is meant to prevent that, but it asks where the character stands:

- a new character is made in a room the simulator does not play, so it always comes in;
- it steps out in Seyda Neen, which is held as soon as one person stands there, and nobody is judged for walking on.

On the first night nearly everybody is new. They all come in and walk apart.

Judging the step out of creation would not help: Seyda Neen is held, so the answer is always yes, and a no would hit somebody
who has just made a character.

## The rule

`[server] holdJoinsSimReal`, 0 = off, 0.95 = the proposed mark (game time over real time).

| when | what |
|---|---|
| the slowest simulator is under the mark in three 10 s windows in a row | the world counts as full at the heads it has. Who leaves is not replaced |
| it is over 0.97 (with 0.95) in three windows in a row | newcomers come in again, one more every 3 s |
| fewer than 20 players | never held |
| no simulator, one that came less than a minute ago, one that holds nothing or was silent half the window | counts as no reading: it never closes the door, and three in a row open it |

The newcomer waits at the login, before they make a character, with the words and the number of finding 1026. Players inside
notice nothing. A dropped player keeps their place for two minutes; staff and the party of somebody inside come in.

The log says why: `sim.joins_held` with speed, mark, region, players inside and people waiting, `sim.joins_still_held` once a
minute, `sim.joins_free` at the end.

## What stays

- It reacts and does not foresee. Who is making a character when the world slows down still comes out later, and people inside
  can go on walking apart. It keeps newcomers from making it worse; it does not promise 0.95.
- So it does not replace a careful number of places at the start.
- The mark is not proven on a real crowd.

## Proof

`simhold1038.test.ts`: the windows, a crawl at 0.136 with only 27 frames in a window, a restart, missing readings, everybody
gone, the log lines; on the wire a stand-in simulator that streams too slowly is read as slow, a newcomer gets a number, who is
inside stays, who dropped comes back, and the door opens when the simulator is gone. No run with a real simulator.

Server only, no engine rebake.
