# 1518: after every stop, one more: the poses that came in meanwhile were all worked through at once

- **Where:** `NetManager::pumpInboundToLua` (`openmw/apps/openmw/mwmp/netmanager.cpp`).
- **What:** while the page stands still (a door on a slow computer, a file that is not there yet) the poses of
  everybody in view go on coming. The first frame after it decoded all of them, made a Lua table of each and
  handed each to its copy. A copy keeps the last 16 (`interp.lua` `MAX_SNAPSHOTS`), so every older one was work
  for nothing. The longer the stop, the longer the next frame.
- **What the player sees:** the picture comes back, moves once and stands still again.
- **Who:** everybody with people near, most in a full town on a slow computer. **Severity:** medium.
- **How much (counted, not timed in a browser):** 30 s beside 100 players and 60 NPCs are 72,000 poses and
  8.4 MB of Lua data in one frame; 2,560 poses and 0.3 MB now. 5 s in Seyda Neen (13 people) are 975 and 208.
  The server holds poses back only when the line is full, not when the page is busy.
- **How found:** by reading what a frame does after a stop; no log line names it.
- **Fix (OT3-2788, engine):** with more than 64 messages waiting, the page goes through them from the newest to
  the oldest and takes out the poses of whoever has 16 newer ones. Whoever stopped or was seen once keeps the
  last place. Events, corrections of our own place and everything that is not a pose are never touched.
- **Counted** in `mp.status().oldPoses`, not in `droppedInbound`: `global.lua` answers a change of that one with a
  request for the whole cell state, and nothing is missing here.
- **Lost on purpose:** a blow that somebody began and ended more than 16 poses ago is not shown any more.
- **Proof:** `server/test/posebacklog1518.test.ts` compiles and runs `mwmp/test/posebacklog_test.cpp` (19 checks); syntax
  gate 12 of 12.
