# 2054. Every item taken writes the whole room to disk twice, with the chest copies of everybody who was ever there

- **Where:** `server/src/server.ts` and `server/src/persist/atomic.ts` (`commitTogether`, `item_move`), the cell record in `server/src/persist/cellstore.ts`.
- **Who is affected:** everybody on the server for a moment, each time somebody takes something in a room that very many characters have looted. Not seen live.
- **Severity:** low in the first weeks, medium on a world with thousands of characters.
- **Ticket:** OT3-3142. No mend before the release: it is the path every item goes, closed for the last two days.

## What

An item taken from a chest or a body is saved at once, together with the character who took it, so that a crash can neither lose nor double it.
For that the server writes the room's whole record twice (once in the world's file, once in the characters' file), and it does nothing else meanwhile.

The record also holds each character's own copy of each chest they opened there. A copy goes after its character has been away for 60 days
(`[persist] viewIdleDays`), but only when the room is read from the disk; a room that is never empty is not read again. So one item taken costs
more with everybody who was ever there.

## Measured

The two stores alone, without a server, on a busy laptop (load 10 to 15), 23 December, one run, 25 takes for each line. A room with 20 chests of 4 kinds of things
each, every character having opened all 20: that is more than one player opens in most rooms, so take it as the upper end.

| characters who were there | the room's record | one item taken: middle of 25 | slow ones (p95) |
|---|---|---|---|
| 0 | 3 KB | 1 ms | 17 ms |
| 50 | 158 KB | 6 ms | 7 ms |
| 256 | 793 KB | 21 ms | 110 ms |
| 1000 | 3.0 MB | 68 ms | 100 ms |
| 2000 | 6.0 MB | 205 ms | 277 ms |
| 5000 | 15 MB | 0.9 s | 1.1 s |

For that long the server answers nobody. "Take all" of several things is several of these.

Bodies in a private world are kept in the same record: 256 killers of one person, 20 kinds of things on the body, make it 232 KB before anybody loots,
and one item taken 9.7 ms instead of 4.3 (finding 1847, counted the same way).

## How it will show

The server logs `persist.slow_commit` with `item_move` and the room's name when one takes 500 ms or more, by the table at some 3000 to 4000
characters in a room like this one. The live log of nine days has no such line. What it does not show: takes of 100 or 200 ms.

## Proposal, after Christmas

The characters' copies in rows of their own, as the things picked up already are (OT3-508): then a take writes one character's copy of one chest.
Until then `viewIdleDays` can be set lower, which helps only in rooms that are read again, at a restart too; what a returning
player then finds in a chest they had emptied is the maintainer's to decide.
