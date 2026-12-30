# 2770: the engine's start was told as a 4.3 s stop in Firefox, and a long stop lost how long the page was held

- **Where:** `play/index.html` (`omwHeld`, `tick` of the telemetry), read with one Firefox start on `98b03052f` (s241, WebGL2, high, 25 December).
- **Who:** nobody who plays; everybody who reads the log lines. The start itself is for every player, in every browser. **Severity:** medium for the log.
- **Status:** the record is mended (OT3-3713, page only, not run in a browser). The start is not shortened.

## The 4.3 s are main() and the first frame

`worstFrameMs=4317 still=4317/eng:642,timer:296,ui=none>ChargenName` was read as "4.3 s without a picture, while the page was free". It is the engine's start:

- The same start's `[boot]` line: `runtimeInit=4621 firstFrame=9150`, 4.5 s: main() about 3.9 s, the first frame of the engine 0.64 s. main() reads
  the content files and loads the first cell in one call, and the browser can draw nothing until it returns. 4,317 is 0.2 s less than these 4,529;
  perhaps Firefox gives the picture after a hold a slightly early time. Not shown.
- `eng:642` is an engine frame beside the gap. The engine has none before main(), and after the first one each waits for a picture. So the gap ends at the first.
- After the first frame there is no room for it. "Connecting" stands at 20.09 s in the log and at 9,157 ms on the page's clock, so the engine, which spoke
  until 21.15, did so until 10.2 s of the page's time. The line went out at 13.5: 3.3 s, too short for a stop of 4.3.
- The second player of that run started just as slowly (4.5 s), and no line tells a stop. Which one it is depends on where the 5 s clock falls.

The player sees the loading screen, whose bar goes on by itself.

## What it is not

| suspect | |
|---|---|
| building the wasm | done 0.7 s after the page began, 3.9 s before main() |
| files, the network | one wait, 0.0 s (`[sfs] waits part=start`) |
| shaders | nothing is drawn before the first frame; that frame has 0.46 s of drawing, after the 3.9 s |
| Firefox alone | **not likely.** `engine.cpp` notes 4,143 ms from `runtimeInit` to `firstFrame` for an old build, browser not named; eight live starts of early December, browsers mixed, had 2.5 s in the middle and 4.8 at most |

How much longer Firefox takes than Chrome on one machine is **not known**: no Chrome start with these lines was kept.

Where the time goes, by the engine's own log, both starts alike to 0.05 s:

| step | s |
|---|---|
| archives and folders | 0.16 |
| the content files | 0.76 |
| from there to the menu's script: the stores, the world, the windows, Lua | 0.93 |
| from there to the first cell: the new game, the ship's models, textures and people | 1.93 |
| from there to "Connecting", in the first frame | 0.68 |

## What our page could do

- **Start sooner:** no. main() needs the content files, and here it began as soon as they were in.
- **Spread it:** only in the engine, by giving the browser a turn between the steps. That saves no time; the page would answer meanwhile. Not worth it before the
  comparison below.
- **Shorten it:** only step by step, and the step to the first cell is the largest. First it needs its parts: `__omwCross`, read at the first frame, has them.

## The run that decides

s241 in Chrome and in Firefox, three each, in turn, quiet machine, WebGL2 in both; keep each run's `server.log`, the next one writes over it. Per start: `firstFrame` less `runtimeInit`,
and the five steps above from the times of `Adding BSA archive /mwdata/Morrowind.bsa`, `Loading content file Morrowind.esm`, `... mp.omwscripts`, `multiplayer enabled`,
`[terrain]`, `session state: Connecting`. Nothing new has to be printed.

- Firefox at most 1.3 times Chrome: there is no Firefox fault; close it.
- One step much longer in Firefox: that step is the next thing to read.
- All steps longer alike: the browser's code for the engine is slower at first use. Then two more Firefox starts with
  `FIREFOX_PREFS='{"javascript.options.wasm_lazy_tiering":false}'`; the page cannot switch that, so it would only settle the question.

## The fault in the record

After a long hold the browser runs what is due in the order it was due: the page's 100 ms timer, the 5 s line, then the picture. The line emptied the timer's stand before
the picture recorded the stop, so the next line told the stop with a small `timer`. Recorded on the same day: `still=5649/eng:5642,timer:569`. By the
operator's page a small `timer` meant "the page was free, the browser drew nothing", the opposite of what happened.

`worker` had the same fault: asking the file worker empties its figure, and the line before the picture asked. A computer that slept could be told with
`worker:260`, which reads "only the page was held".

**Lines of builds without the mend, the Christmas release included:** a large `timer` or `worker` is true, a small one says nothing. Go by `eng`, and leave out the first line of a session.

**Mended:** the timer's stand belongs to the gap it lies in and is read when the picture comes; what the file worker said in
the middle of a stop is kept for the line that tells it; a line that is not sent (no world yet) no longer cuts a stop in two; and gaps
count from the first frame on. `worstFrameMs` goes by the same rule, so the first line of a session can be lower than before.

**Proof:** `server/test/still1980.test.ts`, six tests more. Not run in a browser.
