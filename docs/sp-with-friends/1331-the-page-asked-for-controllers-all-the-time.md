# 1331. The page asked the browser for its controllers twenty times a second, for everybody

- **Where:** `play/index.html`, the loop of finding 1946 (B closes the page's window, A presses its button).
- **Ticket:** OT3-3135. **Severity:** low: main-thread time on slow machines, nothing visible.
- **Who:** everybody, online and in single player, nearly all of them without a controller. Not in the live build: the loop came with 1946.

## What

Every 50 ms the page called `navigator.getGamepads()`, whether or not there was a controller. The call goes through the browser and
makes a new list each time. In the measured page it was the dearest thing the page's own code did.

## Fix

Without a controller the page asks once a second. The browser says when one comes (`gamepadconnected`, at its first button), and from
then on the page asks every 50 ms as before, so the press that brought the controller counts too. When the list is empty again, it
goes back to once a second.

## Proof

`server/test/pagecost1331.test.ts` cuts the loop out of the page and runs it: ten seconds without a controller, 10 asks (the old page
200); the first press and five presses of 50 ms after it all count; unplugged, it is quiet again; a browser that does not send the
event is found within the second. `pagewindows1940.test.ts` (1946) passes as it was. Not tried with a real controller.

Measured in Chromium in processor time of the main thread: the real page, a stand-in engine, 45 people at 20 poses a second, 20 s per
run, the pages in turn, three runs each. All main-thread work in ms per second of play, medians: before 43.9 (40.2 to 45.0), after 37.8
(35.7 to 39.4). That is some 6 ms, a third of it script.

## Looked at and left as it is

- **The scan of the people drawn, once a second.** The 13 ms and the 70 ms at worst told earlier were on the clock, with the processor
  slowed six times and the computer busy; they were waiting, not work. At full speed the scan takes 0.4 ms (0.7 at worst in 40 scans, one run),
  so 2 to 3 ms on a machine six times slower, once a second: no stutter. A version that reads one place instead of forty for people who
  stand still gave the same numbers to the last bit and took 0.35 ms (one run too). That is not worth a change to a number the live logs rest on, and
  spreading the work would mix poses of different moments.
- **The telemetry's frame counter.** With the counter taken out altogether the page costs the same (42.9 against 43.9 ms, within the
  spread). Its time is the browser setting up the next frame, which the next loop pays if the counter does not.
- **The telemetry line, every 5 s.** 1.3 ms at full speed (1.5 at worst in one run), some 8 ms on a machine six times slower.

Page only: no change to the engine, the peer or the server.
