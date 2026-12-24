# 1950. In a full world an answer waits behind messages that are still to be compressed

- **Where:** the `ws` library's compressor, switched on in `server/src/net/ws.ts` (`attachWss`).
- **Who is affected:** everybody on a server with about 200 players or more. Not seen live: never more than two players at a time in nine days.
- **Severity:** high from about 200 players, none at 100 and 150.
- **Ticket:** OT3-3019.
- **Status:** a switch is in, `[limits] compressMessages`, on as before. The maintainer has decided (24 December) that the live server
  gets it off with the Christmas release.

## What

The library compresses and uncompresses ten messages at a time for the whole server, and each takes at least one turn of the server's loop. The others
stand in one line for everybody, and whatever comes next for that player waits with it, because the order must hold: the answer to a blow, a line of
talk, a pong (finding 1951). To a player the server compresses messages of 512 bytes and more. From a player it is nearly all of them: Chromium
compresses every message it sends, from 1 byte up, Firefox nearly every one from 20 bytes up (both tried against a local server with our settings).

## Measured (night of 23 to 24 December)

Tip 500452f1e, the bench `server/bots/swarm.ts` on a quiet laptop (load 0.5 to 3), 45 s, script classes on. **The simulator is a stand-in**, so this is the
server and its network part, not the speed of the whole world. The bots compress what they send as a browser does; they run on the same laptop and
used at most 30 % of a core each. "Answer" is the time until the server
answers a ping, asked twice a second by three to six of the bots; a ping and its answer wait in the same line as a blow or a line of talk, but those
were not timed themselves.

| players | where | compressed | runs | answers p95 | over 0.5 s | main thread | server CPU, cores | down, each |
|---|---|---|---|---|---|---|---|---|
| 100 | three towns | yes | 2 | 3, 3 ms | none | 56, 55 % | 0.84, 0.83 | 29.3 KiB/s |
| 100 | three towns | no | 2 | 14, 16 ms | none | 43, 43 % | 0.49, 0.49 | 29.7 KiB/s |
| 150 | three towns | yes | 1 | 48 ms | none | 75 % | 1.14 | 37.2 KiB/s |
| 150 | three towns | no | 1 | 8 ms | none | 57 % | 0.66 | 37.7 KiB/s |
| 200 | three towns | yes | 1 | **4.5 s** | 270 of 450 | 99 % | 1.44 | 42.3 KiB/s |
| 200 | three towns | no | 1 | 16 ms | none | 70 % | 0.83 | 42.9 KiB/s |
| 256 | three towns | yes | 2 | **no answer within the 45 s** | all but the last few | 95, 99 % | 1.26, 1.33 | not comparable |
| 256 | three towns | no | 2 | 65, 40 ms | none | 87, 88 % | 1.03, 1.04 | 48.0 KiB/s |
| 100 | Seyda Neen, different stories | yes | 1 | 7 ms | none | 62 % | 0.92 | 53.1 KiB/s |
| 100 | Seyda Neen, different stories | no | 1 | 9 ms | none | 54 % | 0.63 | 53.6 KiB/s |
| 150 | Seyda Neen, different stories | no | 1 | 18 ms | none | 74 % | 0.84 | 66.8 KiB/s |
| 256 | Seyda Neen, different stories | yes | 1 | **no answer within the 45 s** | all but the last few | 99 % | 1.36 | not comparable |
| 256 | Seyda Neen, different stories | no | 1 | 1.7 s | 477 of 564 | 99 % | 1.38 | 84.9 KiB/s |

- **Off costs** 1 to 2 % more bytes to each player and 2.1 instead of 1.5 KiB/s from each. A login is not compressed in either case (finding 1636).
- **Off saves** about a third of a core at 100.
- At 256 with compression the server was so far behind that it passed on fewer than half of the players' moves; hence "not comparable".
- 256 in one town is too much for the server without compression too. That has another cause and is not mended here. 200 in one town was not measured.
- A run on the morning before, with bots that compressed only from 1,024 bytes up and other work on the laptop, gave 28 s (p95) at 256 with compression and
  0.16 s without. Real browsers compress more, so it looked better than it is.

**Why off already at 100, where nobody would notice either:** the live machine shares its cores with the simulator and was not measured, so its edge may lie
lower than this laptop's.

## The switch

`[limits] compressMessages = false` and a restart of the server: the server no longer takes the browser's offer, so nothing is compressed in either
direction. Without the key all is as it was. `compresskey1950.test.ts` looks at what was agreed, at the bytes on the socket and at the order of three big
messages, with no key, `true` and `false`.

## Left for January

Commit e17c58898 (not merged) compresses only while there is room, so that few players keep the saving and a crowd does not wait. It covers only what the
server sends, not what browsers send, and was not measured against bots that compress like browsers.

Server only.
