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

Measured in Chromium with the processor slowed six times, 45 people at 20 Hz, no engine (a stand-in state), old and new page in
turn: receiving 26.6 -> 12.9 ms per second of play; the scan 23.1 -> 7.1 ms per second, its usual run 13.2 -> 3.2 ms.

Page only: no change to the engine, the peer or the server.
