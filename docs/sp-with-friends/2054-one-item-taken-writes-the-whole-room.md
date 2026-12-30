# 2054. Every item taken writes the whole room to disk twice, with the chest copies of everybody who was ever there

- **Where:** `server/src/server.ts` and `server/src/persist/atomic.ts` (`commitTogether`, `item_move`), the cell record in `server/src/persist/cellstore.ts`.
- **Who is affected:** everybody on the server for a moment, each time somebody takes something in a room that very many characters have looted. Not seen live.
- **Severity:** low in the first weeks, medium on a world with thousands of characters.
- **Ticket:** OT3-3142. Step A is written (January session), not run yet and played by nobody: unproven. Server only.

## What

An item taken from a chest or a body is saved at once, together with the character who took it, so that a crash can neither lose nor double it.
For that the server writes the room's whole record twice (once in the world's file, once in the characters' file), and it does nothing else meanwhile.
A third time it turns the record into text before every op on the room, taken or not, to be able to undo one that fails; the table below does not count that.

The record also holds each character's own copy of each chest they took from or put into there. A copy goes after its character has been away for 60 days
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

## The mend: step A, the same bytes with less work

- **The text of each copy is kept** between two writes, with the copy itself (`server/src/persist/celltext.ts`). A room's record is put together from its own part, made anew, and the kept
  texts. Whoever changes a room marks it as before, and then all kept texts of that room are dropped; the paths walked all day (take, put, pickup, drop, doors, locks, scripts' variables, the
  simulator's snapshots) name the copies they changed, and only those are made again. Chests with fewer than 16 copies keep nothing.
- **Copies of people long away** go from loaded rooms too, once a day, by the same rule as when a room is read (`viewIdleDays`).

Both files are the same to the byte, so any image can go back.

*The danger* is a path that changes a copy and does not say so: an old copy would be written, a thing lost or doubled. Under the test runner every record is compared with the plain one, over the
whole suite; the running server compares at every 50th write of a room, before every 50th text kept to undo a take, when it leaves memory and once a day, writes what it has in memory, and logs `world.cell_text_stale`. That line must never
be there.

Tests: `roomtext3142.test.ts` (3000 random things, some failing half way, compared with the old way byte by byte; a path that does not say so is found), `roomtake3142.test.ts` (one take through a
server in a room with 1000 copies: the record is made into text once, not three times).

## What is left

- The record is still written whole into both files, and for the second one it is quoted once more. Who picked up what is still gone through whole. Not measured again: no bench before the release.
- "Take all" is still one write for each kind of thing. One write for all that arrive together would change when a thing is on the disk, not only how; it is not built.
- **Step B** changes what is on the disk, so it needs a measurement first and then the maintainer's word: the copies in rows of their own, as the things picked up already are (OT3-508), so that a
  take writes one copy of one chest; and a second record that holds only what changed.
