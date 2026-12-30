# A coarser picture while the graphics card is too slow (OT3-1127)

January session, 2026-12-24. Built on `ot3-january`, in no build yet, **nothing here has run**. "Computed" is from the code and older measurements.

**In short:** when the graphics card, not the processor, makes the frames long, the scene is drawn at 0.75 or 0.6 of its size and stretched over the canvas. Menus and text stay as they are: they are drawn afterwards at the canvas's own size. **Off for everybody** until its pictures and a timing on a built-in card have been judged (the coordinator, 24 December).

## Who it is for

Few machines, but nothing else helps them. Live, 10 to 22 December (from the ticket): a machine on low with WebGL2 had 363 of 371 slow windows with a free main thread; an Intel UHD 605 likewise in 83% of its slow windows. The other integrated cards wait for the main thread in 94%: they are left alone.

## When it acts

| | |
|---|---|
| slow | a frame over 35 ms on low, 22 ms on the others: the lines of the view distance |
| the card is the limit | its own clock (`gpuMs`) says more than the aim (27.8 or 20 ms), more than the engine's time, and at least 0.6 of the frame. No clock: the engine is busy for less than 0.6 of the frame |
| down | after 3 such seconds, to the largest of 0.75 and 0.6 that would reach the aim; never under 400 lines |
| did it help? | after 8 s, by the middle one of the seconds since (at least three; a second in another tab or in a load begins the judging anew). Under 7% quicker: back, and no new try for 2, 4, 8, at most 16 minutes |
| up | with a clock, when the sharper picture would take at most 0.85 of the aim, for 20 s, and not within 30 s of the last change. Without one it can only be tried, after 60 good seconds; a try that fails doubles the wait (2 to 16 minutes) |
| never | in the first 15 s, in a hidden tab, in a second of loading, when a resolution was picked in Options (100% too), with `?rs=` |

**The view distance waits meanwhile.** It steps down on the same long frames, and less land hardly helps a card. While the picture still has a step to give, or one is being judged, the distance gives back what it took on this descent and stands still (`camera.isCardTheLimit`, `viewdistctl.lua` `M.card`). When the picture is at its last step and frames are still long, the distance goes its own way, five seconds after the page last named the card, so a limit that comes and goes does not move the land each time.

## What one change costs

| | WebGPU | WebGL2 |
|---|---|---|
| new targets | scene, depth, three for the effects, one for soft edges: made at once, no copying | the same, for two alternating frames |
| kept draws | all thrown away once: `ensurePostTargets` drops every bind group. One frame recorded in full: 6 to 10 microseconds a draw on the fast machine, so 2 to 8 ms for low's 300 to 800 draws, a multiple on a weak one | none kept |
| programs of the effects | looked up again: **not any more** | compiled and linked again, all of them: **not any more** (`Fx::Pass` keeps its program until its source changes; this also spares a change of window size) |
| water, shadows, small map | untouched | untouched |

So a change is one long frame, not a stop, but it is visible as a jump in sharpness. Hence two large steps and long waits instead of small ones often. Could be cheaper on WebGPU: drop only the bind groups that name the old targets (`releaseTexKeepingBindGroups` does it for textures). Left to the rebuild, which owns that file.

## Switches

`?dynres=1` on, on any tier; `?dynres=0.75` (0.2 to 1) held at that size; the server's `[fx] on = ["dynres"]` on for the low tier at each player's next load, where `?dynres=0` turns it off. The telemetry line has `res=<size>/<steps down>/<steps up>/<steps that did not help>`, or `res=picked`.

## What a run has to show

1. **Pictures:** `?tier=low` with `dynres=0`, `0.75`, `0.6` at one place, by day and in a room, on a 1366x768 and a 1920x1080 window. Is 0.6 still acceptable on the small one (820x461)? If not, `steps` becomes `[1, 0.75]`.
2. **Timing on an integrated card** (the harness's Arc is never the limit on low): s2097 with `MEASURE_AB_QUERY=dynres=0`, `0.75`, `0.75`, `0`: `gpuMs` should fall by about 0.44 of the scene's and effects' share.
3. **The controller:** s2097 with `MEASURE_AB_QUERY=dynres=1` runs it and prints `res=`. Without such a laptop, `HARNESS_GPU=0` makes software rendering the limit; that has no clock, so it tests the second way only.
4. **The long frame of a change** on both renderers, and that nothing else flickers in it.

The harness starts every client that does not name it with `&dynres=0`, so that pictures of one place have one size.

## Doubts

- Without a clock (Firefox, some drivers) "the engine is free" can also mean that the browser itself is slow. Then a step does not help and is taken back after 8 s; seen as two jumps in sharpness, at most every 2 to 16 minutes.
- On a tier with eye adaptation (`?dynres=1` on high) a change may restart it: brightness could settle anew. Not checked, low has none.
