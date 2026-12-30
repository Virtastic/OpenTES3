# Firefox: more short stops than Chrome on the first run through a town (OT3-3548)

25 December 2026. Read from the logs that exist, the code of the page and the sources of Firefox 162 and weston 13. **Nothing was run for this note.**

## What the logs say

s2093 on WebGPU, the walk through Balmora; "own" = without loading screens and waits for files.

| run | frame p50 / p95 | over 100 ms (own) | the longest own | pipelines ready when the world came up |
|---|---|---|---|---|
| Firefox, high, 98b03052f | 25.4 / 25.6 | 15 (13) | 454, 252, 202, 176, 151 | 141 of 231 |
| Chrome, high, 98b03052f | 16.7 / 33.3 | 4 (3) | 217, 133, 117 | 98 of 231 |
| Firefox, low, 98b03052f | 25.4 / 25.6 | 8 (4) | 227, 152, 127, 101 | 134 of 134 |
| Chrome, low, 36aaf16f | 16.7 / 33.3 | 2 (2) | 267, 133 | 88 of 134 |

One run each, so no row proves a share. The server suite worked beside the Firefox high run, and Chrome low is another build than Firefox low. At the border: Firefox 1 (high) and 2 (low), Chrome 1.

## Proven

1. **Part of the difference is our test display, not Firefox.** weston without a screen gave Firefox 39.4 pictures a second: it shows a picture 16 ms
   after the last one and then waits a frame (16.7 ms) less its repaint window (7 ms). Every Firefox frame time is a multiple of 25.2 ms, so "over 100 ms"
   began at a wait of 76 ms there and at just over 100 ms in Chrome. How many of the 13 that makes, the logs cannot say (they hold no times under 100).
   A real screen does not do this. **Mended:** `DISPLAY_CLOCK` in `wasm-build/firefox-cdp.mjs`, 17 ms by the same arithmetic. Firefox numbers from before
   cannot be compared with those after it, frame rates included.
2. **It is not only the display.** 454, 252 and 202 ms are long at any clock.
3. **In Firefox an "async" pipeline is made on the thread that also takes the frames** (`gfx/wgpu_bindings/src/server.rs`: the message is handled in
   order, whatever `is_async` says). In Chrome it is made elsewhere. So the list made ready behind the game (two at a time) can hold pictures in Firefox.
   That it *can* is proven; that it did here is not.

## Against the obvious suspect

On low, Firefox had the whole list ready before the world came up, no picture had a hole, and four own stops up to 227 ms were still there. So
the list is not the whole cause.

## Seen once, not a share

Files were on their way in 2 of 15 long frames on high and in 4 of 8 on low.

## Guessed

- **Garbage collection.** Firefox counts big buffers toward its next collection, and the page makes thousands of WebGPU objects a second.
- **Engine code used for the first time.** Firefox 162 starts wasm functions in its quick compiler and betters them as they are used
  (`javascript.options.wasm_lazy_tiering`).
- **Pipelines on the spot** (up to two a frame for what is on the screen) and **texture uploads**, both copied to another process.

## The run that decides

`S2093_WHY=1` (`wasm-build/long-frames.mjs`) names for every long frame the one thing that filled at least half of it: a file, the browser's collector
(Firefox's own log, the page's process only), the engine (with its parts), anything else that held the page (page scripts or the browser; also Firefox's
cycle collector, which that log leaves out), the browser's graphics process, or the card. The last two are questions sent right behind the engine's
frame: an empty error scope is answered when the graphics process has *taken* everything before it, `onSubmittedWorkDone` when the card has *finished*
it. It is the same in Chrome, where the collector has no log and counts as "held" or as the engine.
The pattern for Firefox's log was written from its source: the first run prints three lines as they are and counts those not understood. That count must
be 0. The clocks of that log and of the page are one fixed distance apart, some hundred ms; it is worked out from the slices themselves and printed. It must be
the same in every stretch of a run, with little "off" and few slices that fit nowhere, or the collector's count is not proven.
The two answers are times until the *page hears* them: while the page is held they read too long, so they count only when nothing held it.
The first line also says the display's step: it must be near 17 ms in both.

| runs, alternating, `HARNESS_LANES=1 HARNESS_RETRY=0`, quiet machine | says |
|---|---|
| `S2093_WHY=1 S2093_LIST=1 S2093_QUERY='tier=high&hdr=0'`, 3 in Firefox and 3 in Chrome | whether a difference is left with the right clock, and which cause leads |
| the same in Firefox with `FIREFOX_PREFS='{"javascript.options.wasm_lazy_tiering":false}'`, 2 | whether "the engine" is code used for the first time |
| the same in Firefox without `S2093_LIST`, 2 | whether the list behind the game causes "the graphics process" |

What would follow (nothing of it is built, because nothing on the page is proven to be the cause):

- *graphics process, with pipelines landed*: in Firefox finish the list behind the loading screen, or one at a time.
- *collector*: fewer objects a frame (bind groups, command buffers, views), then fewer big buffers.
- *engine, gone without lazy tiering*: nothing the page can switch; a warm-up of the walk's functions behind the loading screen is the only way.
- *files*: the same work as for Chrome ([`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md)).

**Limits.** The harness runs Firefox on Linux with WebGPU switched on by hand; players have it on Windows and on Macs, with other drivers. The live
numbers are not split by browser in our notes. The two extra looks a frame (a 5 ms timer, two questions to the graphics process) cost the measured run a little.
