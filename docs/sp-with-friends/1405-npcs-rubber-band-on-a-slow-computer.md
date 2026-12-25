# 1405: on a slow computer every NPC walked past its place and back

- **Where:** `scripts/mp/puppet.lua` (`onUpdate`), `scripts/mp/interp.lua` (`moved`, `target`), `mwmp/puppetmotion.hpp`,
  `mwphysics/mtphysics.cpp`, `mp.puppetState`.
- **What:** the maintainer, in play: "when a computer is slow npcs start to rubber band in there view". An NPC overshot
  its stop, walked back, sometimes several times, and at each corner too. Other players' bodies did the same.
- **Who:** everyone whose picture runs below about 25 fps; the slower, the worse. **Severity:** high.
- **Root cause:** a copy is steered by the gap between where it is seen and where its NPC is. In the browser physics has
  a thread of its own (`async num threads = 1`), so the result of an order is seen one frame later than the frame that
  carried it out. The script measured again in between, saw a body that had not moved, and ordered the same way twice. The
  part of the gap closed in one frame is the frame's length / 0.15 s: a sixth at 60 fps, two thirds at 10 fps, all of it
  at 6. Twice two thirds is too far, and the way back had the same fault.
- **Not the cause:** uneven frame lengths (measured with even ones: nearly the same), and lost or late data from the server.
- **Fix (OT3-2600, client Lua and C++):** the script keeps what it has ordered until the body shows it, steers by the gap
  that is left, and aims at the place of the moment the order will be seen, never past the newest place it was told.
  The engine measures how many frames that takes: each frame it counts the orders it takes in and which of them the bodies
  show (1 with a physics thread, 0 without, as on the sim peer or after a fallback). With 0 nothing changes. It says so in
  the log once, "Physics: an order is seen N frame(s) after it is carried out", and again if it ever changes.
  A body held up by a wall or a crowd is not credited with a way it did not go.
- **Proof:** `wasm-build/lua-tests/slowview.lua` runs the real scripts against a peer-like stream, uneven frames and
  an engine that shows orders 0, 1 or 2 frames late. 15 of its 22 checks fail on the old scripts. Way walked backwards, units a
  minute, before and after:

  | | 8 fps | 12 fps | 20 fps | 60 fps |
  |---|---|---|---|---|
  | NPC walking | 573 / 127 | 357 / 112 | 159 / 40 | 11 / 1 |
  | NPC running | 1529 / 306 | 800 / 273 | 357 / 146 | 81 / 46 |
  | round corners | 260 / 0 | 187 / 0 | 39 / 0 | 3 / 0 |
  | a friend running | 1575 / 391 | 588 / 135 | 273 / 116 | 59 / 26 |
  | to and fro on the spot in a fight | 3680 / 0 | 611 / 0 | 0 / 0 | 0 / 0 |

  Told of a lag that is not there, a copy walks 11 u further behind and does not swing. Also `puppetmotion.test.ts`. No engine was built with it yet and nobody has seen it in the game.
- **In the live log (OT3-2633):** the page's `puppetDrift` line ends in `back=` for friends and `npcBack=` for NPCs, each
  `steps:units:seconds walked:jumps` of the last window (10 s or a little more), and `lag=`. The page repeats a window in two or
  three lines, so compare units per second walked, not sums. In the model today's scripts give about 9 units back per
  second walked at 12 fps, with 1405 and 1406 about 1.5, and at 60 fps next to none.
- **In a browser:** s2166 (one client slowed to about 10 fps) PASS on build 1152f3dc, WebGPU, Arc A750, 2026-12-23 05:43 UTC:
  at 8.0 fps 10 NPCs walked 646 s and stepped back 117 u in all (0.18 u a second), at most 55 ms at a stop, 0 jumps.
- **The price:** below 30 fps a moving copy is drawn a little further behind its NPC: 33 to 43 u in the middle at 12 fps
  walking, 69 to 91 u running. At 60 fps it is the same as before.
- **Left:**
  - the steps back that remain are at stops, where the copy hears late that the NPC has stopped: less with
    [1406](1406-poses-waited-a-frame.md), which also takes the price back;
  - long frames and pauses: [1407](1407-one-long-frame-made-everybody-leap.md). It also ends the one case this fix alone made
    worse, a friend turning corners while the watcher's page stops for a second every 3 s (110, then 256, now 0 u a minute).
