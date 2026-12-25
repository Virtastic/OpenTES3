# 1021. Every message to every player was written as two chunks of its own

- **Where:** `server/src/net/connection.ts` (`wsSend`, `sendLossy`), new `server/src/net/turnwriter.ts`.
- **Who is affected:** everybody on a full server: it is the largest cost that grows with players times what they see.
- **Severity:** high for 100 players and more; no wrong behaviour, only server time.
- **Ticket:** OT3-2256. Follows OT3-525 (one system call per turn and player).

## Cause

A player in a crowded town is sent some 200 small messages a second: bars, poses, the NPCs of each cell. The
messages of one turn of the server's loop already left in one system call, but as a list. The websocket library
makes a new header for each message and hands header and message to the socket separately, and each of these
chunks gets a place in the queue, a callback and an entry in the system call. With 100 players that is about
40,000 chunks a second.

## Fix

The messages of a turn are put behind each other, header and message, in one buffer, and the socket gets that one.
Only messages the library would have passed straight through are taken: uncompressed ones, while it is not busy
compressing an earlier one, up to 16 KB. All others go through the library after what was collected before them.

What the client receives does not change by a byte, nor when: the turn's writes left at the end of the turn before
this too. The limits for a client that does not read count the collected bytes as before.

## Proof

- `server/test/turnwriter.test.ts`: 120 random turns (messages of 0 to 70,000 bytes, text and binary, compressible or
  not) written by the library and by the new code, compared on the raw TCP bytes, with compression negotiated and
  refused. Four deliberate mistakes in the code each make it fail.
- `writecoalesce.test.ts` and `backpressure.test.ts` pass unchanged: one write per turn, the order, the limits.
- What it saves: `docs/CAPACITY-2026-11-16.md` section 9.

The code reads three private fields of the `ws` library. If a later version no longer has them, nothing is taken
over, the old way is used, and the first test says so.

Server only: no rebake, the peer image carries it.
