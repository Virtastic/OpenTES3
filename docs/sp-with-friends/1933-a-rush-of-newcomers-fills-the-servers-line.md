# 1933: a rush of newcomers fills the server's line, and the game's messages share it

- **Where:** `server/src/net/mwdata-routes.ts`, `server/src/net/sharedline.ts` (new), `server/src/gateway/main.ts`. **Ticket:** OT3-3071.
- **What:** a newcomer downloads about 330 MB in the first 2.5 minutes, as fast as their line goes, all of it from our own server.
  Nothing limits the sum. A line of 1.5 Gbit/s is full with 60 people at 25 Mbit/s, and what the players in the game are told leaves by the same line.
- **Who:** everybody who is playing while many arrive. **Severity:** safeguard for release night. The live version has no such limit either.
- **Built, OFF by default (OT3-3071):** `[limits] mwdataMbit`: at most this many Mbit/s for all `/mwdata` downloads together. 0 = no ceiling; then a download
  goes the way it always went.
  - **Live, without a restart:** a number in the file `mwdata-mbit` in the shared data dir (beside `webgpu-off`) counts instead while the file is
    there. It is looked at once a second. Anything but a number is ignored and logged. A download that began without a ceiling ends without one.
  - **Fair between people:** whoever has a piece waiting gets 16 to 64 KB in turn; one person's requests take turns among themselves. Who takes
    their bytes slowly has nothing waiting, and the share goes to the others.
  - **Log:** `mwdata.ceiling` (changed), `mwdata.ceiling_unreadable`, `mwdata.ceiling_tight` (under 1 Mbit/s for each person downloading). The config
    check warns when the number is under 1 Mbit/s for each place.
- **The page's own time limits** are 12 s without a byte and 48 s for a piece of 2 MB. At 1 Mbit/s for one person they hold: with the page's real
  worker every piece arrives and none is asked for twice. At 60, 120 and 256 people under 300 Mbit/s no request waited 6 s for its next bytes.
  So the number must be at least 1 for each place (256 for a full world) and below the speed of the line.
- **Not covered:** `openmw.wasm` and `openmw.data` (15 MB a visitor): the engine container's Caddy sends them. The manifest (small) is not counted either.
- **Proof:** `server/test/sharedline1933.test.ts` (8). And the measurement below. Not run on the real server.

## Measured: how long the game's messages take while the line is full

On a busy laptop: the real download route, 20 players who get 20 messages a second (43 KB/s each), everybody else downloading pieces of 2 MB, two at a
time. The narrow line is a small program: first in, first out, at most about 100 ms of it waiting before the downloads are held back. **It loses nothing.** A real full
line drops packets, and then a game message comes later still, so the rows without a ceiling are the good case.

| line, downloading | ceiling | message, middle | slowest 1 % | latest | a piece of 2 MB |
|---|---|---|---|---|---|
| 200 Mbit/s, nobody | | under 1 ms | 4 ms | 35 ms | |
| 200 Mbit/s, 60 people | none | 201 ms | 409 ms | 453 ms | 9 s |
| 200 Mbit/s, 60 people | 160 | 17 and 10 ms | 54 and 49 ms | 71 and 56 ms | 14 s |
| 600 Mbit/s, 256 people | none | 299 ms | 557 ms | 654 ms | 12 s |
| 600 Mbit/s, 256 people | 480 | 16 ms | 87 ms | 113 ms | 20 s |
| 1500 Mbit/s, 256 people | none | 238 ms | 614 ms | 806 ms | 6 s |
| 1500 Mbit/s, 256 people | 1200 | 31 ms | 149 ms | 223 ms | 9 s |

- With a queue of 300 ms the middle without a ceiling was 399 ms, with one 15 ms (an earlier version with turns of 16 KB).
- That earlier version had one run of three at 200 Mbit/s with a stop of 5.7 s for everybody, downloads too. It did not come back in two runs of the version here. Not
  explained; the laptop had more work than processors.
- Without a ceiling, at 1500 Mbit/s, one download was silent for 10.8 s; the page gives up after 12. With one, 0.9 s at most.
- The downloads got less than the ceiling allows: 80 to 95 %, because timers came late on that laptop.
- Processor: 0.25 of a core at 150 Mbit/s, 0.45 at 400, 0.7 at 990 (without a ceiling 0.5 at 1300). The gateway has one core for this and for passing on the
  game's own messages, so a ceiling over 1000 needs a look at its load.
- **Not known:** the speed of the real line. Nobody has measured it, so there is no recommended number yet.
