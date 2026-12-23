# 1328. The page's own count of the poses it receives made a new object and a new text for each, 900 times a second

- **Where:** `play/index.html`, the tap on the game socket (`__omwActorTap`) and the 1 s scan of the people drawn (`npcPath`).
- **Ticket:** OT3-3020. **Severity:** low to medium: main-thread time on slow machines, nothing visible.
- **Who:** everybody online, most of all where many people stand about. In the live build.

## What

The page listens beside the engine and notes where the server says each actor is, so that telemetry can tell how far the drawn
people are from their true path. It runs on the one main thread that the engine has too. For every pose (45 people at 20 Hz: 900
a second) it built a key from two numbers, looked it up three times and made a new object, and threw an old one away. Once a second
it then walked all the paths inside one long function, which the browser does not compile well, and worked out how far each person
had turned although that is used only for those who walk.

## Fix

The key is made once per actor, the oldest of an actor's 40 poses becomes the newest, the distance from a path is a function of
its own, and the turn is worked out only for those who walk. The object other tools read (`last`, `hist`, `edges`, `events`) is as
it was.

## Proof

`server/test/pagecost1328.test.ts` cuts the code out of the page and runs it beside the old one: 300 batches of 12 actors, the same
last poses, paths, edges and distances to the last bit; 3600 poses in at most 480 objects.

Measured in Chromium in processor time of the main thread (a busy computer hardly enters into it): the real page, a stand-in engine, 45
people at 20 poses a second, about 55 frames a second, 20 s per run, old and new page in turn. Medians of three or four runs, in ms per
second of play: before 55.2 (48.6 to 58.4), with 1328 54.1, with 1329 42.4, with 1330 40.4 (40.3 to 40.7). The numbers contain the
stand-in and the browser's own work. This finding alone: about 1, less than the spread between
runs. Its own two pieces, on the clock with the processor slowed six times (one run each, the computer busy): receiving 26.6 -> 12.9 ms
per second, the scan's usual run 13.2 -> 3.2 ms.

Page only: no change to the engine, the peer or the server.
