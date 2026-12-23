# 1329. Four frame loops of the page ran at every frame with nothing to draw, and one of them had all styles worked out again

- **Where:** `play/index.html` (the two loops of the downed panel and its revive button, the touch look loop), `play/waitoverlay.js`
  (the "Still loading" notice for a page that is blocked).
- **Ticket:** OT3-3021. **Severity:** low to medium: main-thread time on slow machines, nothing visible.
- **Who:** everybody online, on every frame. In the live build.

## What

The page asked for every frame, for ever, four times over: to fill the give-up bar of a player who is not down, to show a revive
button to a player beside whom nobody lies, to send the look of a finger on a computer without a touch screen, and to start the
animation of the notice for a blocked page over again. That last one also made the browser work out the page's styles again at
every frame (48 times a second in the measurement), although the notice stood at the same point as before.

## Fix

- The first three run only while there is something to draw; the poll that sees the change starts them.
- The notice is started over at most five times a second, and at once when the loading screen goes or the tab comes back. Its own
  delay is 200 ms longer, so it never comes earlier than 3 s after the last frame. It can come up to 0.2 s later than before
  (3.0 to 3.2 s): the one difference there is, and it is in a page that hangs.

## Proof

`server/test/pagecost1328.test.ts`: the downed block cut out of the page, 60 frames of quiet play run no loop, a player who lies
down or somebody to revive runs one at every frame, and it ends when the button is let go; ten seconds of frames start the notice
over 40 to 60 times instead of 600, and it comes 3.0 to 3.25 s after the last one. Both fail on the page as it was.
`wasm-build/waitoverlay.test.mjs` as well (one line of it had been failing since the shared buffer grew to 64 bytes: mended).
Scenario s866 now asks for a block at least 0.2 s longer; it has not run with this.

Measured in Chromium in processor time of the main thread (a busy computer hardly enters into it): the real page, a stand-in engine, 45
people at 20 poses a second, about 55 frames a second, 20 s per run, old and new page in turn. Medians of three or four runs, in ms per
second of play: before 55.2 (48.6 to 58.4), with 1328 54.1, with 1329 42.4, with 1330 40.4 (40.3 to 40.7). The numbers contain the
stand-in and the browser's own work. This finding alone: about 12, or 0.2 ms per frame: the
largest of the three. The styles are worked out 5 times a second instead of 55.

Page only: no change to the engine, the peer or the server.
