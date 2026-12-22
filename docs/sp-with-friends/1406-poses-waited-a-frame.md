# 1406: a copy heard a frame late that its NPC had stopped

- **Where:** `mwlua/luaevents.cpp` (`addLocalEventThisFrame`), `mp.sendPose`, `scripts/mp/actors.lua` (`sendPose`),
  `ghosts.lua`, `global.lua` (`kit.sendPose`).
- **What:** the second part of [1405](1405-npcs-rubber-band-on-a-slow-computer.md). The place of an NPC comes in with the
  frame's global events, and a global script passes it to the copy with `sendEvent`. The engine keeps such an event for the
  next frame: 16 ms at 60 fps, 80 to 125 ms at 8 to 12 fps. For that long the copy went on after its NPC had stopped, and
  then walked back.
- **Who:** everyone below about 25 fps, for every NPC and every friend's body. **Severity:** high, with 1405.
- **Fix (OT3-2618, client Lua and C++):** `mp.sendPose` delivers a pose in the frame it came in. It never overtakes another
  event sent to the same body before it (a detach, a death), and a body that got its script just now takes the ordinary way.
- **Proof:** `slowview.lua` "1406". On top of 1405, units walked backwards a minute and distance behind the NPC, before and after:

  | | 8 fps | 12 fps | 30 fps | 60 fps |
  |---|---|---|---|---|
  | walking, way back | 105 / 77 | 105 / 56 | 13 / 0 | 1 / 0 |
  | walking, behind | 59 / 45 | 43 / 34 | 25 / 24 | 20 / 19 |
  | running, way back | 263 / 173 | 252 / 177 | 82 / 48 | 42 / 20 |
  | running, behind | 127 / 97 | 92 / 72 | 53 / 51 | 41 / 41 |

  That is as close as before 1405 again. The order of events: `puppetmotion.test.ts` "1406" compiles the engine's rule;
  the way of the poses: `run.lua` "1406" (NPCs, ghosts, friends). No engine was built with it yet and nobody has seen it in the game.
- **Left:** frames longer than 0.2 s ([1405](1405-npcs-rubber-band-on-a-slow-computer.md), "Left"): with some of those a
  running copy makes a few more jumps than with 1405 alone (9 to 15 a minute with a 0.2 s frame every 3 s).
