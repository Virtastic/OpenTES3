# 1877: the server cut the simulator's connection when it was more than 1 MB behind in reading

- **Where:** `server/src/net/connection.ts` (`sendBinaryFrame`).
- **What:** a reader with more than 1 MB unread (`[limits] maxBufferedBytesHard`) is taken for one that has stopped, and the next pose
  sent to it ends the connection (`BACKLOG`). The rule held for the simulator too. When that starts into a full world, it gets
  the sheet, the pack and the facts of every player at once, and the poses of all players on top. Cut, it dials again and
  gets the same again.
- **Who:** the whole world, with many players, right after a restart of the simulator or on a machine under load. **Severity:** high.
- **The native client has no limit that ends the connection here:** one message may have 64 MB; past 4 MB waiting it lets poses go
  and nothing else; the decoder has no limit on values (only 32 nested tables).
- **Fix (OT3-3043):** 256 MB for the simulator, and a warning `simpeer.reading_behind` above 1 MB. For players nothing changes.
- **One that has really stopped is still cut,** by the clock and not by the bytes: a process that no longer reads after 50 s without a
  pong; one whose game loop hangs while its reading thread goes on (it still answers the ping, and nothing piles up in the server)
  by the restart of a simulator whose cells have all fallen silent (`simpeer.restart_silent`), which this does not touch.
- **Proof:** `server/test/peerbehind1877.test.ts` (the unread bytes are a stand-in value in the first test; the second has a
  simulator that reads nothing, megabytes waiting for it and the clock put forward: cut by the ping). Server rebuild only. No scenario has run.

## Measured on the server (23 December, `server/bots/simstart.ts`)

A world of bots, a third of them in three towns, each with 300 kinds of things, 110 spells and 35 things and spells of their own making (a heavy
character; the figures are assumed, not taken from a real one), 120 quests begun, every fourth with a companion. The connection of
a stand-in simulator is cut and made again; this is what the server wrote to it in the ten seconds after.

| players | written | in the login's own turn | most waiting unread | login held the loop | the old code |
|---|---|---|---|---|---|
| 100 | 10.8 MiB | 6.4 MiB | 6.6 MiB | 0.4 s | not run |
| 200 | 20.5 MiB | 12.3 MiB | 14.1 MiB | 0.5 s | not run |
| 256 | 17.7 MiB | 15.4 MiB | 16.5 MiB | 2.3 s | **cut: BACKLOG, 6.6 s after the crash** (16.0 MiB waiting) |
| 256, with finding 1878 | 11.0 MiB | 10.3 MiB | 10.7 MiB | 1.1 s | |

- **The bytes and the cut are the result; the times are rough:** other work ran on the machine (load 16 to 45), and at 256 the server was
  far behind already before the cut (half its answers took over 3 s), which is also why it wrote less there than at 200.
- **The largest kinds** at 200: the sheets (`AvatarState`) 14.5 MiB, the records of made things 3.3 MiB, the players' inputs 1.1 MiB, the
  list of places to simulate 0.8 MiB, the grants of cells 0.4 MiB.
- **A split of the sheets over seconds is not worth it:** with 1878 the login holds the loop about a second at 256 players on a busy machine,
  after some 14 s in which the world stood still anyway (finding 867), and a body whose sheet came later than its place would
  stand there as a stranger.
- **Every player's cell had a simulator again** 0.5 s (100) and 0.7 s (200) after its login began, by the server's own steps. At 256 95 % had one
  after 1.4 to 2.6 s, and a few had none within the twelve seconds. Before that come the 1 s wait after a crash, up to 2 s to the next
  pass and the start of the engine (about 11 s by a note in the code, not measured); its loading of the cells comes after.
- **The players' answers** (half of them / 95 % within): at 100 22 / 313 ms before the cut and 14 / 221 ms after; at 200 0.07 / 2.7 s before and
  0.24 / 1.9 s after; at 256 6 / 11 s before and 8 / 15 s after, which only says that this machine was too busy for 256.
- Not in it: the real engine, which reads on a thread of its own while it loads.
